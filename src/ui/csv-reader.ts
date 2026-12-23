import { CSV_PREVIEW_MAX_COLS, CSV_PREVIEW_MAX_ROWS, parseCsvAsync, type CsvTable } from '../parsers/csv';
import type { AppSettings, DocumentMeta } from '../types';
import { CATEGORY_LABELS } from '../formats';
import { icons } from './icons';
import { escapeHtml } from './sheets';

const ROW_HEIGHT = 38;
const HEADER_HEIGHT = 38;

export interface CsvReaderOptions {
  doc: DocumentMeta;
  content: string;
  settings: AppSettings;
  onSettingsChange: () => void;
  onProgress: () => void;
}

export interface CsvReaderHandle {
  destroy: () => void;
}

function numericColumns(table: CsvTable): boolean[] {
  const columns = new Array<boolean>(table.totalCols).fill(false);
  const sample = table.rows.slice(0, 200);
  if (!sample.length) return columns;
  const numericPattern = /^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?$/;
  for (let c = 0; c < table.totalCols; c++) {
    let filled = 0;
    let numeric = 0;
    for (const row of sample) {
      const cell = (row[c] ?? '').trim();
      if (!cell) continue;
      filled++;
      if (numericPattern.test(cell)) numeric++;
    }
    columns[c] = filled > 0 && numeric / filled >= 0.7;
  }
  return columns;
}

export function mountCsvReader(root: HTMLElement, options: CsvReaderOptions): CsvReaderHandle {
  const { doc, content, settings } = options;
  let destroyed = false;
  let table: CsvTable | undefined;
  let tableEl: HTMLTableElement | undefined;
  let tbody: HTMLTableSectionElement | undefined;
  let numericCols: boolean[] = [];
  let windowStart = -1;
  let windowEnd = -1;
  let frame = 0;
  let saveTimer = 0;

  root.innerHTML = `<div class="reader-shell csv-shell">
    <header class="reader-bar glass">
      <button type="button" class="icon-button" data-view="library" aria-label="返回">${icons.back}</button>
      <div class="reader-title"><strong>${escapeHtml(doc.name)}</strong><small data-csv-subtitle>${CATEGORY_LABELS.csv} · 正在解析…</small></div>
      <span class="reader-tools"></span>
    </header>
    <main class="csv-main">
      <div id="csv-notice" class="csv-notice" role="status" hidden></div>
      <div class="csv-stage" id="csv-stage"><p class="csv-loading">正在解析表格…</p></div>
    </main>
    <footer class="reader-bottom glass">
      <button type="button" class="bottom-button" data-csv-zoom="-1" aria-label="缩小字号">A−</button>
      <span class="bottom-info" data-csv-size>${settings.csv.fontSize}px</span>
      <button type="button" class="bottom-button" data-csv-zoom="1" aria-label="放大字号">A＋</button>
      <span class="control-divider"></span>
      <button type="button" class="bottom-button compact ${settings.csv.zebra ? 'active' : ''}" data-csv-toggle="zebra" aria-pressed="${settings.csv.zebra}">斑马纹</button>
      <button type="button" class="bottom-button compact ${settings.csv.freezeHeader ? 'active' : ''}" data-csv-toggle="freezeHeader" aria-pressed="${settings.csv.freezeHeader}">冻结首行</button>
      <button type="button" class="bottom-button compact ${settings.csv.freezeFirstColumn ? 'active' : ''}" data-csv-toggle="freezeFirstColumn" aria-pressed="${settings.csv.freezeFirstColumn}">冻结首列</button>
    </footer>
  </div>`;

  const stage = root.querySelector<HTMLElement>('#csv-stage')!;
  const notice = root.querySelector<HTMLElement>('#csv-notice')!;
  const subtitle = root.querySelector<HTMLElement>('[data-csv-subtitle]')!;

  function applyClasses(): void {
    if (!tableEl) return;
    tableEl.classList.toggle('zebra', settings.csv.zebra);
    tableEl.classList.toggle('freeze-header', settings.csv.freezeHeader);
    tableEl.classList.toggle('freeze-col', settings.csv.freezeFirstColumn);
  }

  function updateNotice(): void {
    if (!table?.truncated) { notice.hidden = true; return; }
    const parts: string[] = [];
    if (table.truncatedRows) parts.push(`文件较大，当前仅预览前 ${table.rows.length} 行`);
    if (table.truncatedCols) parts.push(`仅显示前 ${table.totalCols} 列`);
    notice.textContent = `${parts.join('，')}，其余内容未加载。`;
    notice.hidden = false;
  }

  function renderWindow(force = false): void {
    if (!table || !tbody) return;
    const total = table.rows.length;
    const header = settings.csv.freezeHeader ? HEADER_HEIGHT : 0;
    const viewTop = Math.max(0, stage.scrollTop - header);
    const first = Math.max(0, Math.floor(viewTop / ROW_HEIGHT) - 6);
    const count = Math.ceil(stage.clientHeight / ROW_HEIGHT) + 12;
    const last = Math.min(total, first + count);
    if (!force && first === windowStart && last === windowEnd) return;
    windowStart = first;
    windowEnd = last;
    const cols = Math.max(1, table.totalCols);
    const top = first * ROW_HEIGHT;
    const bottom = Math.max(0, (total - last) * ROW_HEIGHT);
    const rows = table.rows.slice(first, last).map((row, offset) => {
      const index = first + offset;
      const cells = Array.from({ length: cols }, (_, c) => `<td class="${numericCols[c] ? 'num' : ''}">${escapeHtml(row[c] ?? '')}</td>`).join('');
      return `<tr class="csv-row${index % 2 ? ' alt' : ''}" data-row="${index}">${cells}</tr>`;
    }).join('');
    tbody.innerHTML = `${top ? `<tr class="csv-spacer"><td colspan="${cols}" style="height:${top}px"></td></tr>` : ''}${rows}${bottom ? `<tr class="csv-spacer"><td colspan="${cols}" style="height:${bottom}px"></td></tr>` : ''}`;
  }

  stage.addEventListener('scroll', () => {
    if (!tableEl) return;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; renderWindow(); });
    doc.progress.scrollY = stage.scrollTop;
    doc.progress.scrollLeft = stage.scrollLeft;
    const max = Math.max(1, stage.scrollHeight - stage.clientHeight);
    doc.progress.percent = Math.min(1, Math.max(0, stage.scrollTop / max));
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => { if (!destroyed) options.onProgress(); }, 350);
  }, { passive: true });

  root.querySelectorAll<HTMLButtonElement>('[data-csv-zoom]').forEach(button => button.addEventListener('click', () => {
    settings.csv.fontSize = Math.min(20, Math.max(11, settings.csv.fontSize + Number(button.dataset.csvZoom)));
    options.onSettingsChange();
    const label = root.querySelector('[data-csv-size]');
    if (label) label.textContent = `${settings.csv.fontSize}px`;
  }));
  root.querySelectorAll<HTMLButtonElement>('[data-csv-toggle]').forEach(button => button.addEventListener('click', () => {
    const key = button.dataset.csvToggle as 'zebra' | 'freezeHeader' | 'freezeFirstColumn';
    settings.csv[key] = !settings.csv[key];
    const active = settings.csv[key];
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    applyClasses();
    renderWindow(true);
    options.onSettingsChange();
  }));

  void parseCsvAsync(content, { maxRows: CSV_PREVIEW_MAX_ROWS, maxCols: CSV_PREVIEW_MAX_COLS }).then(result => {
    if (destroyed) return;
    table = result;
    // Truncated previews only know the rows/cols they loaded; keep the real totals from import.
    const rowTotal = result.truncatedRows ? (doc.rowCount ?? result.totalRows) : result.totalRows;
    const colTotal = result.truncatedCols ? (doc.columnCount ?? result.totalCols) : result.totalCols;
    doc.rowCount = rowTotal;
    doc.columnCount = colTotal;
    doc.lineCount = rowTotal + 1;
    subtitle.textContent = `${CATEGORY_LABELS.csv} · ${rowTotal} 行 × ${colTotal} 列`;
    updateNotice();
    if (!result.headers.length) {
      stage.innerHTML = '<p class="sheet-empty">这份表格没有可显示的内容。</p>';
      return;
    }
    numericCols = numericColumns(result);
    tableEl = document.createElement('table');
    tableEl.className = 'csv-table';
    tableEl.innerHTML = `<thead><tr>${result.headers.map((header, index) => `<th class="${numericCols[index] ? 'num' : ''}">${escapeHtml(header || `列 ${index + 1}`)}</th>`).join('')}</tr></thead><tbody></tbody>`;
    tbody = tableEl.querySelector('tbody')!;
    applyClasses();
    stage.replaceChildren(tableEl);
    stage.scrollTop = doc.progress.scrollY ?? 0;
    stage.scrollLeft = doc.progress.scrollLeft ?? 0;
    renderWindow(true);
    if (stage.scrollTop !== (doc.progress.scrollY ?? 0)) {
      stage.scrollTop = doc.progress.scrollY ?? 0;
      renderWindow(true);
    }
  }).catch(() => {
    if (destroyed) return;
    stage.innerHTML = '<p class="sheet-empty">这份表格无法解析，可能已损坏。</p>';
  });

  return {
    destroy: () => {
      destroyed = true;
      window.clearTimeout(saveTimer);
      if (frame) cancelAnimationFrame(frame);
    }
  };
}
