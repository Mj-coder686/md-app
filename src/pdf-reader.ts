import { getDocument, GlobalWorkerOptions, PDFWorker, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { MarkdownDocument } from './types';

GlobalWorkerOptions.workerSrc = workerUrl;
// Reuse the idle parser thread across files; each reader still destroys its own document.
const sharedWorker = new PDFWorker();

export interface PdfOutlineEntry {
  title: string;
  /** 1-based page number, or null when the bookmark has no resolvable in-document destination. */
  page: number | null;
  /** 1-based nesting depth used by the drawer indentation (--level). */
  level: number;
}

interface RawOutlineNode {
  title?: string;
  dest?: string | Array<unknown> | null;
  items?: RawOutlineNode[];
  children?: RawOutlineNode[];
}

const MAX_OUTLINE_LEVEL = 6;
const OUTLINE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>';
const CLOSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[char]!);
}

/** Parse the page-number field: accepts "12", " 12 ", "12页" and clamps to [1, pageCount]. */
export function parsePageInput(value: string, pageCount: number, fallback: number): number {
  const limit = Math.max(1, Math.floor(pageCount));
  const safeFallback = Math.min(limit, Math.max(1, Math.round(Number.isFinite(fallback) ? fallback : 1)));
  const match = String(value).match(/-?\d+/);
  if (!match) return safeFallback;
  const parsed = Math.round(Number(match[0]));
  if (!Number.isFinite(parsed)) return safeFallback;
  return Math.min(limit, Math.max(1, parsed));
}

/** Resolve a PDF outline (bookmarks) tree into a flat list carrying 1-based page numbers. */
export async function loadPdfOutline(pdf: PDFDocumentProxy): Promise<PdfOutlineEntry[]> {
  let roots: RawOutlineNode[] | null = null;
  try { roots = await pdf.getOutline() as unknown as RawOutlineNode[] | null; } catch { return []; }
  if (!roots?.length) return [];

  async function resolvePage(dest: RawOutlineNode['dest']): Promise<number | null> {
    try {
      if (!dest) return null;
      const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
      if (!Array.isArray(explicit) || !explicit.length) return null;
      const first = explicit[0];
      let index: number;
      if (typeof first === 'number') index = first;
      else if (first && typeof first === 'object') index = await pdf.getPageIndex(first as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
      else return null;
      return Number.isInteger(index) && index >= 0 && index < pdf.numPages ? index + 1 : null;
    } catch { return null; }
  }

  const entries: PdfOutlineEntry[] = [];
  async function walk(nodes: RawOutlineNode[], level: number): Promise<void> {
    for (const node of nodes) {
      const page = await resolvePage(node.dest);
      const title = (node.title ?? '').trim() || (page ? `第 ${page} 页` : '未命名书签');
      entries.push({ title, page, level: Math.min(level, MAX_OUTLINE_LEVEL) });
      const children = node.items ?? node.children;
      if (children?.length) await walk(children, level + 1);
    }
  }
  await walk(roots, 1);
  return entries;
}

function outlineItemMarkup(entry: PdfOutlineEntry): string {
  const page = entry.page === null ? '' : String(entry.page);
  const disabled = entry.page === null ? ' disabled' : '';
  return `<button type="button" data-pdf-outline-page="${page}"${disabled} style="--level:${entry.level}">${escapeHtml(entry.title)}</button>`;
}

export function mountPdf(root: HTMLElement, doc: MarkdownDocument, changed: () => void): () => void {
  root.innerHTML = `<div class="pdf-stage" tabindex="0" aria-label="PDF 页面，左右滑动翻页"><div class="pdf-sheet"><canvas aria-label="PDF 内容"></canvas></div><p class="pdf-message" role="status">正在打开本地 PDF…</p></div>
    <button type="button" class="icon-button pdf-outline-toggle" data-pdf-outline aria-label="大纲" title="大纲" aria-expanded="false" aria-controls="pdf-outline-root" disabled style="position:fixed;right:12px;bottom:calc(70px + env(safe-area-inset-bottom, 0px));z-index:6;border:1px solid var(--line);background:var(--surface);color:var(--text);box-shadow:0 2px 10px rgba(0,0,0,.12);opacity:.35">${OUTLINE_ICON}</button>
    <footer class="reading-controls"><button data-pdf-prev aria-label="上一页">‹</button><label><input data-pdf-page type="number" min="1" inputmode="numeric" aria-label="页码"><span data-pdf-count>/ —</span></label><button data-pdf-next aria-label="下一页">›</button><span class="control-divider"></span><button data-pdf-zoom="-1" aria-label="缩小">−</button><button data-pdf-fit aria-label="适应宽度">100%</button><button data-pdf-zoom="1" aria-label="放大">＋</button></footer>
    <div id="pdf-outline-root"></div>`;
  const stage = root.querySelector<HTMLElement>('.pdf-stage')!;
  const sheet = root.querySelector<HTMLElement>('.pdf-sheet')!;
  let canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  const cache = new Map<string, HTMLCanvasElement>();
  let saveTimer = 0, restoring = true;
  const message = root.querySelector<HTMLElement>('.pdf-message')!;
  const pageInput = root.querySelector<HTMLInputElement>('[data-pdf-page]')!;
  const outlineButton = root.querySelector<HTMLButtonElement>('[data-pdf-outline]')!;
  const drawerRoot = root.querySelector<HTMLElement>('#pdf-outline-root')!;
  let pdf: PDFDocumentProxy | undefined;
  let outline: PdfOutlineEntry[] | undefined;
  let drawerOpen = false;
  let task: RenderTask | undefined, warmTask: RenderTask | undefined;
  let warmTimer = 0;
  let alive = true;
  let generation = 0;
  let zoom = Math.min(3, Math.max(1, doc.zoom ?? 1));
  let page = Math.max(1, doc.page ?? 1);
  const loading = getDocument({ worker: sharedWorker, data: new Uint8Array(doc.data!.slice(0)), cMapUrl: new URL('pdf/cmaps/', document.baseURI).href,
    cMapPacked: true, standardFontDataUrl: new URL('pdf/standard_fonts/', document.baseURI).href,
    wasmUrl: new URL('pdf/wasm/', document.baseURI).href, isEvalSupported: false });

  function controls(): void {
    pageInput.value = String(page); pageInput.max = String(pdf?.numPages ?? 1);
    root.querySelector('[data-pdf-count]')!.textContent = `/ ${pdf?.numPages ?? '—'}`;
    root.querySelector('[data-pdf-fit]')!.textContent = `${Math.round(zoom * 100)}%`;
    root.querySelector<HTMLButtonElement>('[data-pdf-prev]')!.disabled = !pdf || page <= 1;
    root.querySelector<HTMLButtonElement>('[data-pdf-next]')!.disabled = !pdf || page >= pdf.numPages;
    const hasOutline = Boolean(outline?.length);
    outlineButton.disabled = !hasOutline;
    outlineButton.style.opacity = hasOutline ? '1' : '.35';
    outlineButton.title = hasOutline ? '大纲' : outline === undefined ? '正在读取大纲…' : '这份 PDF 没有大纲';
    if (!hasOutline && drawerOpen) closeOutline();
  }
  function cacheKey(number: number): string { return `${number}:${stage.clientWidth}:${zoom}:${window.devicePixelRatio}`; }
  function remember(id: string, item: HTMLCanvasElement): void {
    cache.delete(id); cache.set(id, item);
    let pixels = [...cache.values()].reduce((sum, entry) => sum + entry.width * entry.height, 0);
    while (cache.size > 3 || (pixels > 12_000_000 && cache.size > 1)) {
      const oldest = cache.keys().next().value!; pixels -= cache.get(oldest)!.width * cache.get(oldest)!.height; cache.delete(oldest);
    }
  }
  async function raster(pdfPage: PDFPageProxy, width: number, background = false): Promise<HTMLCanvasElement> {
    const item = document.createElement('canvas'); item.setAttribute('aria-label', 'PDF 内容');
    const base = pdfPage.getViewport({ scale: 1 });
    const viewport = pdfPage.getViewport({ scale: width / base.width });
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(8_000_000 / (viewport.width * viewport.height)));
    item.width = Math.max(1, Math.floor(viewport.width * ratio)); item.height = Math.max(1, Math.floor(viewport.height * ratio));
    item.style.width = `${viewport.width}px`; item.style.height = `${viewport.height}px`;
    const render = pdfPage.render({ canvas: item, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
    if (background) warmTask = render; else task = render;
    await render.promise; return item;
  }
  function warmNext(ticket: number): void {
    if (!pdf || zoom !== 1 || page >= pdf.numPages) return;
    const number = page + 1, id = cacheKey(number), width = Math.max(200, stage.clientWidth - 24);
    if (cache.has(id)) return;
    warmTimer = window.setTimeout(() => {
      void (async () => {
        const next = await pdf!.getPage(number);
        if (!alive || ticket !== generation) return;
        const item = await raster(next, width, true);
        if (alive && ticket === generation) remember(id, item);
      })().catch(() => { /* Prefetch is optional; opening the page still reports actual failures. */ });
    }, 180);
  }
  async function paint(resetScroll = false): Promise<void> {
    if (!pdf || !alive) return;
    const ticket = ++generation;
    const targetScroll = doc.scrollY ?? 0;
    restoring = true;
    task?.cancel(); warmTask?.cancel(); window.clearTimeout(warmTimer);
    if (task) await task.promise.catch(() => {});
    const pdfPage = await pdf.getPage(page);
    if (!alive || ticket !== generation) return;
    const id = cacheKey(page);
    const cached = cache.get(id);
    if (cached) {
      canvas = cached; sheet.style.width = canvas.style.width; sheet.style.transform = ''; sheet.replaceChildren(canvas);
      message.hidden = true; if (resetScroll) { stage.scrollTop = 0; stage.scrollLeft = 0; doc.scrollY = 0; }
      else stage.scrollTop = targetScroll;
      restoring = false;
      remember(id, cached);
      doc.page = page; doc.pageCount = pdf.numPages; doc.zoom = zoom; changed(); controls(); warmNext(ticket); return;
    }
    const width = Math.max(200, stage.clientWidth - 24) * zoom;
    const rendered = await raster(pdfPage, width);
    if (!alive || ticket !== generation) return;
    canvas = rendered;
    sheet.style.transform = ''; sheet.style.width = canvas.style.width; sheet.replaceChildren(canvas);
    remember(id, canvas);
    message.hidden = true;
    if (resetScroll) { stage.scrollTop = 0; stage.scrollLeft = 0; doc.scrollY = 0; }
    else stage.scrollTop = targetScroll;
    restoring = false;
    doc.page = page; doc.pageCount = pdf.numPages; doc.zoom = zoom; changed(); controls(); warmNext(ticket);
  }
  function failed(error: unknown): void {
    if (!alive || (error as Error).name === 'RenderingCancelledException') return;
    message.hidden = false;
    restoring = false;
    message.textContent = (error as Error).name === 'PasswordException' ? '这份 PDF 有密码，暂时无法打开。' : (error as Error).name === 'InvalidPDFException' ? '这份文件不是有效的 PDF，或内容不完整。' : 'PDF 页面绘制失败，请尝试重新打开。这不一定是文件损坏。';
    console.error('PDF reading failed:', error);
  }
  function goToPage(target: number, topIfSame = false): void {
    if (!pdf) { controls(); return; }
    const next = Math.min(pdf.numPages, Math.max(1, Math.round(target)));
    if (next === page) {
      if (topIfSame && (stage.scrollTop !== 0 || stage.scrollLeft !== 0 || (doc.scrollY ?? 0) !== 0)) {
        stage.scrollTop = 0; stage.scrollLeft = 0; doc.scrollY = 0; changed();
      }
      controls(); return;
    }
    page = next; doc.page = page; doc.scrollY = 0; changed(); controls(); void paint(true).catch(failed);
  }
  function turn(delta: number): void {
    if (pdf) goToPage(page + delta);
  }
  function commitPageInput(): void {
    if (!pdf) { controls(); return; }
    goToPage(parsePageInput(pageInput.value, pdf.numPages, page));
  }
  function onOutlineKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); closeOutline(true); }
  }
  function openOutline(): void {
    if (!outline?.length || drawerOpen) return;
    drawerOpen = true;
    drawerRoot.innerHTML = `<div class="drawer-backdrop" data-pdf-outline-close></div><aside class="toc-drawer pdf-outline-drawer" role="dialog" aria-modal="true" aria-labelledby="pdf-outline-title"><header><div><small>文档导航</small><h2 id="pdf-outline-title">大纲</h2></div><button type="button" class="icon-button bare" data-pdf-outline-close aria-label="关闭大纲">${CLOSE_ICON}</button></header><nav>${outline.map(outlineItemMarkup).join('')}</nav></aside>`;
    outlineButton.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', onOutlineKey);
    drawerRoot.querySelector<HTMLButtonElement>('nav button:not([disabled])')?.focus({ preventScroll: true });
  }
  function closeOutline(restoreFocus = false): void {
    if (!drawerOpen) return;
    drawerOpen = false;
    drawerRoot.innerHTML = '';
    outlineButton.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onOutlineKey);
    if (restoreFocus) outlineButton.focus({ preventScroll: true });
  }
  function setZoom(value: number, x = stage.clientWidth / 2, y = stage.clientHeight / 2): void {
    const ratio = Math.min(3, Math.max(1, value)) / zoom;
    const left = (stage.scrollLeft + x) * ratio - x;
    doc.scrollY = Math.max(0, (stage.scrollTop + y) * ratio - y);
    zoom = Math.min(3, Math.max(1, value)); doc.zoom = zoom; changed(); controls(); void paint().then(() => { if (alive) stage.scrollLeft = left; }).catch(failed);
  }
  root.querySelector('[data-pdf-prev]')!.addEventListener('click', () => turn(-1));
  root.querySelector('[data-pdf-next]')!.addEventListener('click', () => turn(1));
  pageInput.addEventListener('focus', () => pageInput.select());
  pageInput.addEventListener('change', commitPageInput);
  pageInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); commitPageInput(); pageInput.blur(); }
    else if (event.key === 'Escape') { pageInput.value = String(page); pageInput.blur(); }
  });
  outlineButton.addEventListener('click', () => { if (drawerOpen) closeOutline(); else openOutline(); });
  drawerRoot.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-pdf-outline-close]')) { closeOutline(true); return; }
    const item = target.closest<HTMLButtonElement>('[data-pdf-outline-page]');
    if (!item || item.disabled) return;
    const targetPage = Number(item.dataset.pdfOutlinePage);
    if (!Number.isFinite(targetPage) || targetPage < 1) return;
    closeOutline();
    goToPage(targetPage, true);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-pdf-zoom]').forEach(button => button.addEventListener('click', () => setZoom(zoom + Number(button.dataset.pdfZoom) * .25)));
  root.querySelector('[data-pdf-fit]')!.addEventListener('click', () => setZoom(1));
  stage.addEventListener('keydown', event => { if (event.key === 'ArrowRight') turn(1); if (event.key === 'ArrowLeft') turn(-1); });
  stage.addEventListener('scroll', () => { if (restoring) return; doc.scrollY = stage.scrollTop; window.clearTimeout(saveTimer); saveTimer = window.setTimeout(changed, 180); }, { passive: true });
  let startX = 0, startY = 0, pinching = false, distance = 0, pinchZoom = 1, nextZoom = 1, pinchX = 0, pinchY = 0;
  stage.addEventListener('touchstart', event => {
    if (event.touches.length === 2) {
      pinching = true; distance = Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY); pinchZoom = zoom; nextZoom = zoom;
      const rect = stage.getBoundingClientRect();
      pinchX = (event.touches[0].clientX + event.touches[1].clientX) / 2 - rect.left;
      pinchY = (event.touches[0].clientY + event.touches[1].clientY) / 2 - rect.top;
    } else if (event.touches.length === 1) { startX = event.touches[0].clientX; startY = event.touches[0].clientY; }
  }, { passive: true });
  stage.addEventListener('touchmove', event => {
    if (pinching && event.touches.length === 2) {
      event.preventDefault();
      nextZoom = Math.min(3, Math.max(1, pinchZoom * Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY) / Math.max(1, distance)));
      sheet.style.transformOrigin = `${stage.scrollLeft + pinchX}px ${stage.scrollTop + pinchY}px`; sheet.style.transform = `scale(${nextZoom / zoom})`;
      root.querySelector('[data-pdf-fit]')!.textContent = `${Math.round(nextZoom * 100)}%`;
    }
  }, { passive: false });
  stage.addEventListener('touchend', event => {
    if (pinching) { if (event.touches.length === 0) { pinching = false; setZoom(nextZoom, pinchX, pinchY); } return; }
    const touch = event.changedTouches[0];
    if (touch && zoom === 1) {
      const dx = touch.clientX - startX, dy = touch.clientY - startY;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) turn(dx < 0 ? 1 : -1);
    }
  }, { passive: true });
  stage.addEventListener('touchcancel', () => { if (pinching) { pinching = false; setZoom(nextZoom, pinchX, pinchY); } }, { passive: true });
  let lastWidth = stage.clientWidth;
  const resize = new ResizeObserver(() => { if (stage.clientWidth === lastWidth) return; lastWidth = stage.clientWidth; if (pdf) void paint().catch(failed); }); resize.observe(stage);
  controls();
  void loading.promise.then(async result => {
    if (!alive) { void result.destroy(); return; }
    pdf = result; page = Math.min(page, pdf.numPages); controls();
    void paint().catch(failed);
    const loaded = await loadPdfOutline(pdf);
    if (!alive) return;
    outline = loaded;
    controls();
  }).catch(failed);
  return () => { alive = false; generation++; resize.disconnect(); window.clearTimeout(saveTimer); window.clearTimeout(warmTimer); document.removeEventListener('keydown', onOutlineKey); changed(); cache.clear(); task?.cancel(); warmTask?.cancel(); void loading.destroy(); };
}
