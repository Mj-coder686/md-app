import './style.css';
import 'katex/dist/katex.min.css';
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { DocumentMeta, EditorMode, LibraryCategory, LibraryQuery, SortMode, StoredState, Theme, ViewMode } from './types';
import {
  deleteDocumentData, loadDocumentBinary, loadDocumentContent, loadState,
  saveDocumentBinary, saveDocumentContent, saveMetadata
} from './store';
import { MAX_FILE_BYTES, readDocument } from './import-document';
import { ACCEPT_ATTRIBUTE, CATEGORY_LABELS, classifyFile, formatSize, safeClassify } from './formats';
import { queryDocuments } from './library-query';
import { applyAppearance } from './settings';
import { AppError, errorMessage, isQuotaError } from './errors';
import { decorateRenderedMarkdown, plainTextFromMarkdown, renderMarkdown, type TocEntry } from './markdown';
import { mountMarkdownEditor, type MarkdownEditorHandle } from './markdown-editor';
import {
  cloneDefaultMarkdownRules, markdownRuleError, markdownStyleOptions, newMarkdownRule,
  type MarkdownRule, type MarkdownRuleStyle
} from './markdown-rules';
import { bindTextZoom } from './text-zoom';
import { icons } from './ui/icons';
import { closeTopSheet, escapeHtml, openActionSheet, openConfirmSheet, openPromptSheet, openSheet, showToast } from './ui/sheets';
import { libraryResultsView, libraryView } from './ui/library';
import { settingsView } from './ui/settings';
import { mountCodeReader } from './ui/code-reader';
import { mountCsvReader } from './ui/csv-reader';
import type { PdfOutlineItem, PdfReaderHandle } from './pdf-reader';

const SAMPLE = `# 欢迎使用轻阅

这是一个只在本机工作的文档阅读器，支持 PDF、Word（.docx）、Markdown、CSV、JSON、YAML 与代码文件。点击首页右下角的 **＋**，就可以导入手机里的文档。

## 常用格式

- **粗体**、*斜体*、~~删除线~~ 与 [链接](https://example.com)
- [x] 支持任务清单
- [ ] 也支持未完成项目

> 简单的工具，也可以有舒服的阅读体验。

### 表格

| 功能 | 状态 |
| --- | --- |
| 完全离线 | ✓ |
| 数学公式 | ✓ |
| 代码高亮 | ✓ |

### 数学公式

行内公式：$E = mc^2$

$$
\\int_{-\\infty}^{\\infty} e^{-x^2} \\, dx = \\sqrt{\\pi}
$$

### 代码

\`\`\`javascript
const localFirst = true;
console.log('内容只留在你的设备里');
\`\`\`
`;

const ReaderFiles = registerPlugin<{ drainFiles(): Promise<{ files: Array<{ name: string; base64?: string; content?: string; error?: string }> }>; addListener(name: string, callback: () => void): Promise<unknown> }>('ReaderFiles');

const app = document.querySelector<HTMLDivElement>('#app')!;
const fileInput = document.querySelector<HTMLInputElement>('#file-input')!;

let state: StoredState;
let view: 'library' | 'reader' | 'settings' = 'library';
let mode: ViewMode = 'read';
let editMode: EditorMode = 'live';
let toc: TocEntry[] = [];
let searchTerm = '';
let readerContent = '';
let saveTimer = 0;
let progressTimer = 0;
let query: LibraryQuery = { category: 'all', search: '', sort: 'recent' };
let expanded = false;
let cleanupReader: (() => void) | undefined;
let markdownEditor: MarkdownEditorHandle | undefined;
let pdfHandle: PdfReaderHandle | undefined;
let pdfOutline: PdfOutlineItem[] = [];
let renderGeneration = 0;
let importing = false;
let ready = false;
let restoringPosition = false;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function currentDocument(): DocumentMeta | undefined {
  return state.documents.find(doc => doc.id === state.currentId);
}

function normalizeName(value: string, ext: string): string {
  const trimmed = value.trim() || `未命名.${ext}`;
  return /\.[^.]+$/.test(trimmed) ? trimmed : `${trimmed}.${ext}`;
}

async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date);
}

function recordPosition(): void {
  if (!state) return;
  try { saveMetadata(state); } catch { showToast('阅读位置未能保存，请检查本机空间。'); }
}

function scheduleProgressSave(): void {
  window.clearTimeout(progressTimer);
  progressTimer = window.setTimeout(recordPosition, 350);
}

function persistSettings(): void {
  applyAppearance(state.settings);
  try { saveMetadata(state); } catch { showToast('设置保存失败，请检查本机空间。'); }
}

/* ---------- Rendering ---------- */

function render(): void {
  restoringPosition = false;
  renderGeneration++;
  cleanupReader?.(); cleanupReader = undefined;
  markdownEditor?.destroy(); markdownEditor = undefined;
  pdfHandle = undefined; pdfOutline = [];
  applyAppearance(state.settings);
  if (view === 'library') renderLibrary();
  else if (view === 'settings') renderSettings();
  else void renderReader();
}

function bindCommonNav(): void {
  document.querySelectorAll<HTMLElement>('[data-view]').forEach(el => el.addEventListener('click', async () => {
    if (mode === 'edit') await flushEditor();
    recordPosition();
    view = el.dataset.view as typeof view;
    searchTerm = '';
    window.scrollTo(0, 0);
    render();
  }));
}

/* ---------- Android back gesture / button ---------- */

let backLeaving = false;
let exitArmedUntil = 0;

async function navigateBackToLibrary(): Promise<void> {
  if (backLeaving) return;
  backLeaving = true;
  try {
    if (mode === 'edit') await flushEditor();
    recordPosition();
    view = 'library';
    mode = 'read';
    searchTerm = '';
    window.scrollTo(0, 0);
    render();
  } finally {
    backLeaving = false;
  }
}

/** Returns true when the app handled the gesture; false lets Android finish the activity. */
function handleAndroidBack(): boolean {
  if (!ready) return false;
  if (closeTopSheet()) return true;
  if (view === 'reader' || view === 'settings') {
    void navigateBackToLibrary();
    return true;
  }
  if (query.search.trim()) {
    query.search = '';
    const input = document.querySelector<HTMLInputElement>('#library-search');
    if (input) input.value = '';
    refreshLibraryResults();
    return true;
  }
  if (query.category !== 'all') {
    query.category = 'all';
    refreshLibraryResults();
    return true;
  }
  const now = Date.now();
  if (now < exitArmedUntil) {
    exitArmedUntil = 0;
    return false;
  }
  exitArmedUntil = now + 2000;
  showToast('再返回一次退出轻阅');
  return true;
}

declare global {
  interface Window { __qingyueHandleBack?: () => boolean; }
}
window.__qingyueHandleBack = handleAndroidBack;

function renderLibrary(): void {
  const result = queryDocuments(state.documents, query);
  app.innerHTML = libraryView({ result, query, expanded, documentCount: state.documents.length });
  bindLibraryEvents();
}

function bindLibraryEvents(): void {
  bindCommonNav();
  const search = document.querySelector<HTMLInputElement>('#library-search');
  search?.addEventListener('input', event => {
    if ((event as InputEvent).isComposing) return;
    query.search = search.value;
    refreshLibraryResults();
  });
  search?.addEventListener('compositionend', () => {
    if (!search) return;
    query.search = search.value;
    refreshLibraryResults();
  });
  document.querySelector('[data-action="focus-search"]')?.addEventListener('click', () => search?.focus());
  document.querySelectorAll<HTMLButtonElement>('.category-chips [data-category]').forEach(button => {
    button.addEventListener('click', () => {
      query.category = button.dataset.category as LibraryCategory;
      expanded = false;
      refreshLibraryResults();
    });
  });
  document.querySelector('[data-action="fab"]')?.addEventListener('click', openFabSheet);
  bindResultEvents();
}

function bindResultEvents(): void {
  document.querySelectorAll<HTMLElement>('[data-open-doc]').forEach(el => el.addEventListener('click', () => { void openDocument(el.dataset.openDoc!); }));
  document.querySelectorAll<HTMLElement>('[data-doc-menu]').forEach(el => el.addEventListener('click', event => {
    event.stopPropagation();
    openDocMenu(el.dataset.docMenu!);
  }));
  document.querySelector('[data-action="toggle-expand"]')?.addEventListener('click', () => { expanded = !expanded; refreshLibraryResults(); });
  document.querySelectorAll<HTMLButtonElement>('[data-sort]').forEach(button => button.addEventListener('click', () => {
    query.sort = button.dataset.sort as SortMode;
    refreshLibraryResults();
  }));
  document.querySelector('[data-action="import"]')?.addEventListener('click', () => pickFiles(false));
}

function refreshLibraryResults(): void {
  const container = document.querySelector('#library-results');
  const result = queryDocuments(state.documents, query);
  if (!container) { renderLibrary(); return; }
  container.outerHTML = libraryResultsView({ result, query, expanded, documentCount: state.documents.length });
  document.querySelectorAll<HTMLButtonElement>('.category-chips [data-category]').forEach(button => {
    const category = button.dataset.category as LibraryCategory;
    const active = category === query.category;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    const count = button.querySelector('small');
    if (count) count.textContent = String(result.counts[category]);
  });
  bindResultEvents();
}

/* ---------- Import & document lifecycle ---------- */

function pickFiles(multiple: boolean): void {
  fileInput.multiple = multiple;
  fileInput.value = '';
  fileInput.click();
}

function openFabSheet(): void {
  openActionSheet({
    title: '添加文档',
    actions: [
      { id: 'import', label: '导入本地文件', icon: icons.import },
      { id: 'new-md', label: '新建 Markdown', icon: icons.edit },
      { id: 'batch', label: '批量导入', icon: icons.folder }
    ],
    onSelect: id => {
      if (id === 'import') pickFiles(false);
      else if (id === 'batch') pickFiles(true);
      else if (id === 'new-md') void createBlankMarkdown();
    }
  });
}

interface ImportOutcome {
  added: number;
  skipped: number;
  failures: string[];
  firstId?: string;
}

interface ImportOneResult {
  id: string;
  status: 'added' | 'skipped';
}

async function importOne(name: string, data: ArrayBuffer): Promise<ImportOneResult> {
  if (data.byteLength > MAX_FILE_BYTES) throw new AppError('E_FILE_TOO_LARGE', '文件超过 80 MB，请选择较小的文件。');
  const payload = await readDocument(name, data);
  const fingerprint = await sha256Hex(data);
  const existing = state.documents.find(doc => doc.name === name && doc.fingerprint === fingerprint);
  if (existing) return { id: existing.id, status: 'skipped' };
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const doc: DocumentMeta = {
    id, name,
    ext: payload.format.ext, category: payload.format.category, type: payload.format.type, language: payload.format.language,
    sizeBytes: data.byteLength, ...payload.stats,
    contentRef: `${payload.format.type === 'text' ? 'documents' : 'files'}:${id}`,
    fingerprint, createdAt: now, updatedAt: now, lastOpenedAt: now, progress: { percent: 0 }
  };
  try {
    if (payload.content !== undefined) await saveDocumentContent(id, payload.content);
    if (payload.binary) await saveDocumentBinary(id, payload.binary);
    state.documents.unshift(doc);
    saveMetadata(state);
  } catch (error) {
    state.documents = state.documents.filter(item => item.id !== id);
    try { await deleteDocumentData(id); } catch { /* rollback best effort */ }
    if (isQuotaError(error)) throw new AppError('E_STORAGE_FULL', '导入失败，本机存储空间可能不足。');
    throw error;
  }
  if (doc.type === 'pdf') void probePdfMeta(doc, data.slice(0));
  void navigator.storage?.persist?.();
  return { id, status: 'added' };
}

async function probePdfMeta(doc: DocumentMeta, data: ArrayBuffer): Promise<void> {
  try {
    const { probePdf } = await import('./pdf-reader');
    doc.pageCount = await probePdf(data);
    try { saveMetadata(state); } catch { /* page count is optional metadata */ }
  } catch { /* The reader reports actual PDF errors when opened. */ }
}

async function importFileList(files: File[]): Promise<ImportOutcome> {
  const outcome: ImportOutcome = { added: 0, skipped: 0, failures: [] };
  if (importing) { showToast('上一份文档正在导入，请稍候。'); return outcome; }
  importing = true;
  try {
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      if (files.length > 1) showToast(`正在导入 ${index + 1}/${files.length}：${file.name}`);
      try {
        const result = await importOne(file.name, await file.arrayBuffer());
        if (result.status === 'skipped') outcome.skipped++;
        else outcome.added++;
        if (!outcome.firstId) outcome.firstId = result.id;
      } catch (error) {
        outcome.failures.push(`${file.name}：${errorMessage(error)}`);
      }
    }
  } finally { importing = false; }
  return outcome;
}

async function createTextDocument(name: string, content: string, open = true): Promise<DocumentMeta> {
  const format = safeClassify(name) ?? safeClassify('未命名.md')!;
  const finalName = safeClassify(name) ? name : `${name.replace(/\.[^.]*$/, '') || name}.md`;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const doc: DocumentMeta = {
    id, name: finalName, ext: format.ext, category: format.category, type: 'text', language: format.language,
    sizeBytes: new Blob([content]).size, lineCount: content.split('\n').length, wordCount: plainTextFromMarkdown(content).length,
    contentRef: `documents:${id}`, createdAt: now, updatedAt: now, lastOpenedAt: now, progress: { percent: 0 }
  };
  try {
    await saveDocumentContent(id, content);
    state.documents.unshift(doc);
    saveMetadata(state);
  } catch (error) {
    state.documents = state.documents.filter(item => item.id !== id);
    try { await deleteDocumentData(id); } catch { /* rollback best effort */ }
    if (isQuotaError(error)) throw new AppError('E_STORAGE_FULL', '保存失败，本机存储空间可能不足。');
    throw error;
  }
  if (open) await openDocument(id);
  return doc;
}

async function createBlankMarkdown(): Promise<void> {
  const existing = state.documents.find(doc => doc.category === 'md' && doc.name === '未命名.md');
  if (existing) { await openDocument(existing.id); return; }
  await createTextDocument('未命名.md', '# 未命名\n\n从这里开始写。\n');
}

async function openDocument(id: string): Promise<void> {
  const doc = state.documents.find(item => item.id === id);
  if (!doc) return;
  if (mode === 'edit') await flushEditor();
  recordPosition();
  state.currentId = id;
  doc.lastOpenedAt = new Date().toISOString();
  view = 'reader'; mode = 'read'; searchTerm = ''; toc = []; readerContent = '';
  window.scrollTo(0, 0);
  try { saveMetadata(state); } catch { /* reading still works */ }
  render();
}

fileInput.addEventListener('change', async () => {
  const files = [...(fileInput.files ?? [])];
  fileInput.value = '';
  if (!files.length) return;
  const outcome = await importFileList(files);
  if (files.length === 1) {
    if (outcome.failures.length) { showToast(outcome.failures[0]); return; }
    if (outcome.firstId) {
      if (outcome.skipped) showToast('这份文档已在本机，已为你打开。');
      await openDocument(outcome.firstId);
    }
    return;
  }
  if (outcome.added || outcome.skipped) showToast(`已导入 ${outcome.added} 份${outcome.skipped ? `，${outcome.skipped} 份已存在` : ''}`);
  if (outcome.failures.length) showToast(`${outcome.failures.length} 个文件导入失败：${outcome.failures[0]}`);
  if (outcome.added) { view = 'library'; mode = 'read'; render(); }
});

/* ---------- Document menu ---------- */

function openDocMenu(id: string): void {
  const doc = state.documents.find(item => item.id === id);
  if (!doc) return;
  openActionSheet({
    title: doc.name,
    subtitle: `${CATEGORY_LABELS[doc.category]} · ${formatSize(doc.sizeBytes)}`,
    actions: [
      { id: 'open', label: '打开', icon: icons.eye },
      { id: 'rename', label: '重命名', icon: icons.edit },
      { id: 'details', label: '文件详情', icon: icons.info },
      { id: 'export', label: '导出原文件', icon: icons.download },
      { id: 'delete', label: '从书架移除', icon: icons.trash, destructive: true }
    ],
    onSelect: action => {
      if (action === 'open') void openDocument(doc.id);
      else if (action === 'rename') openRenameSheet(doc);
      else if (action === 'details') showDocDetails(doc);
      else if (action === 'export') void exportDocument(doc);
      else if (action === 'delete') confirmRemove(doc);
    }
  });
}

function openRenameSheet(doc: DocumentMeta): void {
  openPromptSheet({
    title: '重命名',
    value: doc.name,
    placeholder: `文件名.${doc.ext}`,
    confirmLabel: '保存',
    onSubmit: value => { void renameDocument(doc, value); }
  });
}

async function renameDocument(doc: DocumentMeta, value: string): Promise<void> {
  let name = value.trim();
  if (!name) return;
  if (!/\.[^.]+$/.test(name)) name = `${name}.${doc.ext}`;
  if (name === doc.name) return;
  doc.name = name;
  doc.updatedAt = new Date().toISOString();
  try { saveMetadata(state); } catch { showToast('保存失败，请检查本机空间。'); }
  if (view === 'reader' && state.currentId === doc.id) render();
  else renderLibrary();
  showToast('已重命名');
}

function showDocDetails(doc: DocumentMeta): void {
  const rows: Array<[string, string]> = [
    ['文件名', doc.name],
    ['格式', `${CATEGORY_LABELS[doc.category]}${doc.language ? ` · ${doc.language}` : ''}`],
    ['大小', formatSize(doc.sizeBytes)]
  ];
  if (doc.lineCount != null) rows.push(['行数', String(doc.lineCount)]);
  if (doc.wordCount != null) rows.push(['字数', String(doc.wordCount)]);
  if (doc.rowCount != null) rows.push(['数据行', `${doc.rowCount}${doc.columnCount != null ? ` × ${doc.columnCount} 列` : ''}`]);
  if (doc.pageCount != null) rows.push(['页数', String(doc.pageCount)]);
  rows.push(['存储位置', doc.contentRef]);
  rows.push(['阅读进度', doc.progress.percent > 0 ? `${Math.round(doc.progress.percent * 100)}%` : '尚未开始']);
  rows.push(['创建时间', formatDateTime(doc.createdAt)]);
  rows.push(['最近修改', formatDateTime(doc.updatedAt)]);
  rows.push(['最近打开', formatDateTime(doc.lastOpenedAt)]);
  openSheet(`<header class="sheet-head"><h2>文件详情</h2></header><dl class="detail-list">${rows.map(([label, value]) => `<div class="detail-row"><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl><button type="button" class="sheet-cancel" data-sheet-close>关闭</button>`, { className: 'sheet-tall' });
}

async function exportDocument(doc: DocumentMeta): Promise<void> {
  try {
    let blob: Blob;
    if (doc.type === 'pdf' || doc.type === 'docx' || doc.type === 'xlsx') {
      const data = await loadDocumentBinary(doc.id);
      if (!data) throw new AppError('E_MISSING_DATA', '本机原文件已缺失，无法导出。');
      blob = new Blob([data], { type: 'application/octet-stream' });
    } else {
      const content = await loadDocumentContent(doc.id);
      if (content === undefined) throw new AppError('E_MISSING_DATA', '本机正文已缺失，无法导出。');
      blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = doc.name;
    document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('已导出原文件');
  } catch (error) { showToast(errorMessage(error, '导出失败，请重试。')); }
}

function confirmRemove(doc: DocumentMeta): void {
  openConfirmSheet({
    title: `移除「${doc.name}」？`,
    message: '将从本机删除这份文档及阅读进度，操作不可撤销。',
    confirmLabel: '从书架移除',
    destructive: true,
    onConfirm: async () => {
      try { await deleteDocumentData(doc.id); } catch { /* metadata still removable */ }
      state.documents = state.documents.filter(item => item.id !== doc.id);
      if (state.currentId === doc.id) state.currentId = null;
      try { saveMetadata(state); } catch { showToast('书架状态保存失败。'); }
      if (view === 'reader') { view = 'library'; mode = 'read'; render(); }
      else renderLibrary();
      showToast('已从书架移除');
    }
  });
}

/* ---------- Settings ---------- */

function toggleSetting(key: string): void {
  const settings = state.settings;
  if (key === 'csv.zebra') settings.csv.zebra = !settings.csv.zebra;
  else if (key === 'csv.freezeHeader') settings.csv.freezeHeader = !settings.csv.freezeHeader;
  else if (key === 'csv.freezeFirstColumn') settings.csv.freezeFirstColumn = !settings.csv.freezeFirstColumn;
  else if (key === 'code.lineNumbers') settings.code.lineNumbers = !settings.code.lineNumbers;
  else if (key === 'code.wrap') settings.code.wrap = !settings.code.wrap;
}

function adjustSetting(key: string, direction: number): void {
  const settings = state.settings;
  if (key === 'fontSize') settings.fontSize = clamp(settings.fontSize + direction, 14, 24);
  else if (key === 'lineHeight') settings.lineHeight = Math.round(clamp(settings.lineHeight + direction * 0.1, 1.4, 2.4) * 10) / 10;
  else if (key === 'csv.fontSize') settings.csv.fontSize = clamp(settings.csv.fontSize + direction, 11, 20);
  else if (key === 'code.fontSize') settings.code.fontSize = clamp(settings.code.fontSize + direction, 11, 20);
}

function renderSettings(): void {
  app.innerHTML = settingsView(state.settings);
  bindCommonNav();
  document.querySelectorAll<HTMLButtonElement>('[data-theme-option]').forEach(button => button.addEventListener('click', () => {
    state.settings.theme = button.dataset.themeOption as Theme;
    persistSettings();
    renderSettings();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-accent]').forEach(button => button.addEventListener('click', () => {
    state.settings.customAccent = button.dataset.accent || null;
    persistSettings();
    renderSettings();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-toggle]').forEach(button => button.addEventListener('click', () => {
    toggleSetting(button.dataset.toggle!);
    persistSettings();
    renderSettings();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-step]').forEach(button => button.addEventListener('click', () => {
    const [key, direction] = button.dataset.step!.split(':');
    adjustSetting(key, Number(direction));
    persistSettings();
    renderSettings();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-segment]').forEach(button => button.addEventListener('click', () => {
    const [key, value] = button.dataset.segment!.split(':');
    if (key === 'fontStyle') state.settings.fontStyle = value === 'serif' ? 'serif' : 'sans';
    else if (key === 'lineWidth') state.settings.lineWidth = value === 'wide' ? 'wide' : 'narrow';
    persistSettings();
    renderSettings();
  }));
}

/* ---------- Reader ---------- */

async function renderReader(): Promise<void> {
  const doc = currentDocument();
  if (!doc) { view = 'library'; render(); return; }
  const ticket = renderGeneration;
  if (doc.type === 'pdf') {
    app.innerHTML = `<div class="reader-shell pdf-shell">
      <header class="reader-bar glass">
        <button type="button" class="icon-button" data-view="library" aria-label="返回">${icons.back}</button>
        <div class="reader-title"><strong>${escapeHtml(doc.name)}</strong><small>PDF · 离线阅读</small></div>
        <div class="reader-tools"><button type="button" class="icon-button" data-action="pdf-outline" aria-label="大纲" hidden>${icons.toc}</button></div>
      </header>
      <main id="pdf-root"></main>
    </div>`;
    bindCommonNav();
    document.querySelector('[data-action="pdf-outline"]')?.addEventListener('click', openPdfOutline);
    const data = await loadDocumentBinary(doc.id);
    if (ticket !== renderGeneration) return;
    if (!data) { renderMissingState(doc); return; }
    const { mountPdf } = await import('./pdf-reader');
    if (ticket !== renderGeneration) return;
    const handle = mountPdf(document.querySelector('#pdf-root')!, doc, data, {
      onChange: scheduleProgressSave,
      onOutline: items => {
        pdfOutline = items;
        const button = document.querySelector<HTMLButtonElement>('[data-action="pdf-outline"]');
        if (button) button.hidden = !items.length;
      }
    });
    pdfHandle = handle;
    cleanupReader = () => handle.destroy();
    return;
  }
  if (doc.type === 'xlsx') { renderExcelReader(doc); return; }
  const content = await loadDocumentContent(doc.id);
  if (ticket !== renderGeneration) return;
  if (content === undefined) { renderMissingState(doc); return; }
  readerContent = content;
  if (doc.category === 'csv') {
    const handle = mountCsvReader(app, { doc, content, settings: state.settings, onSettingsChange: persistSettings, onProgress: scheduleProgressSave });
    cleanupReader = () => handle.destroy();
    bindCommonNav();
    return;
  }
  if (doc.category === 'code' || doc.category === 'json' || doc.category === 'yaml' || doc.category === 'txt') {
    restoringPosition = true;
    const handle = mountCodeReader(app, { doc, content, settings: state.settings, onSettingsChange: persistSettings });
    cleanupReader = () => handle.destroy();
    bindCommonNav();
    const savedScrollY = doc.progress.scrollY ?? 0;
    requestAnimationFrame(() => {
      if (ticket !== renderGeneration) return;
      window.scrollTo(0, savedScrollY);
      restoringPosition = false;
    });
    return;
  }
  await renderDocumentText(doc, content, ticket);
}

function renderMissingState(doc: DocumentMeta): void {
  app.innerHTML = `<div class="reader-shell">
    <header class="reader-bar glass"><button type="button" class="icon-button" data-view="library" aria-label="返回">${icons.back}</button><div class="reader-title"><strong>${escapeHtml(doc.name)}</strong><small>文件缺失</small></div><span class="reader-tools"></span></header>
    <div class="reserved-wrap"><section class="reserved-card"><span class="empty-icon">${icons.info}</span><h2>本机文件缺失</h2><p>这份文档的本地内容可能已被清理，无法打开。请重新导入原文件。</p><div class="reserved-actions"><button type="button" class="secondary-button" data-view="library">返回文档</button></div></section></div>
  </div>`;
  bindCommonNav();
}

function renderExcelReader(doc: DocumentMeta): void {
  app.innerHTML = `<div class="reader-shell">
    <header class="reader-bar glass"><button type="button" class="icon-button" data-view="library" aria-label="返回">${icons.back}</button><div class="reader-title"><strong>${escapeHtml(doc.name)}</strong><small>Excel · 解析接口已预留</small></div><span class="reader-tools"></span></header>
    <div class="reserved-wrap"><section class="reserved-card">
      <span class="reserved-badge">XLS</span>
      <h2>${escapeHtml(doc.name)}</h2>
      <p>Excel 解析接口已预留，当前版本暂不支持预览，可导出原文件查看。</p>
      <p class="reserved-meta">${formatSize(doc.sizeBytes)} · 已保存在本机</p>
      <div class="reserved-actions"><button type="button" class="primary-button" data-action="export-doc">导出原文件</button><button type="button" class="secondary-button" data-view="library">返回文档</button></div>
    </section></div>
  </div>`;
  bindCommonNav();
  document.querySelector('[data-action="export-doc"]')?.addEventListener('click', () => { void exportDocument(doc); });
}

async function renderDocumentText(doc: DocumentMeta, content: string, ticket: number): Promise<void> {
  const isWord = doc.category === 'word';
  const isEditing = doc.category === 'md' && mode === 'edit';
  restoringPosition = mode === 'read';

  if (isEditing) {
    const modeLabel = editMode === 'live' ? '即时渲染' : '源码模式';
    app.innerHTML = `<div class="reader-shell editing">
      <header class="reader-bar glass">
        <button type="button" class="icon-button" data-view="library" aria-label="返回">${icons.back}</button>
        <div class="reader-title"><strong>${escapeHtml(doc.name)}</strong><small>正在编辑 · ${modeLabel}</small></div>
        <div class="reader-tools">
          <div class="editor-mode-switch" role="group" aria-label="编辑视图">
            <button type="button" class="editor-mode-button ${editMode === 'live' ? 'active' : ''}" data-action="editor-mode" data-editor-mode="live" aria-pressed="${editMode === 'live'}">即时</button>
            <button type="button" class="editor-mode-button ${editMode === 'source' ? 'active' : ''}" data-action="editor-mode" data-editor-mode="source" aria-pressed="${editMode === 'source'}">源码</button>
          </div>
          <button type="button" class="icon-button" data-action="regex-settings" aria-label="编辑正则规则" title="正则规则">${icons.regex}</button>
          <button type="button" class="icon-button" data-action="toggle-mode" aria-label="完成编辑">${icons.eye}</button>
        </div>
      </header>
      <main class="editor-area">
        <input id="doc-name" class="doc-name-input" value="${escapeHtml(doc.name)}" aria-label="文档名" autocomplete="off">
        <div id="markdown-editor" class="markdown-editor-host"></div>
        <div class="editor-status"><span id="editor-mode-label">${modeLabel}</span><span id="char-count">${content.length} 字符</span></div>
      </main>
      <div id="drawer-root"></div>
    </div>`;
    bindReaderEvents();
    const host = document.querySelector<HTMLElement>('#markdown-editor');
    if (host) {
      markdownEditor = mountMarkdownEditor(host, {
        value: content,
        rules: state.markdownRules,
        mode: editMode,
        onChange: length => {
          const count = document.querySelector('#char-count');
          if (count) count.textContent = `${length} 字符`;
          scheduleEditorSave();
        }
      });
    }
    return;
  }

  const tools = `<button type="button" class="icon-button" data-action="search" aria-label="搜索">${icons.search}</button><button type="button" class="icon-button" data-action="toc" aria-label="目录">${icons.toc}</button>${isWord ? '' : `<button type="button" class="icon-button" data-action="toggle-mode" aria-label="编辑">${icons.edit}</button>`}`;
  app.innerHTML = `<div class="reader-shell">
    <header class="reader-bar glass">
      <button type="button" class="icon-button" data-view="library" aria-label="返回">${icons.back}</button>
      <div class="reader-title"><strong>${escapeHtml(doc.name)}</strong><small>${isWord ? 'Word' : 'Markdown'} · 离线阅读</small></div>
      <div class="reader-tools">${tools}</div>
    </header>
    <div id="search-bar" class="search-bar glass ${searchTerm ? 'visible' : ''}">
      <span>${icons.search}</span><input id="search-input" placeholder="在文档中查找" value="${escapeHtml(searchTerm)}"><button type="button" data-action="close-search" aria-label="关闭搜索">${icons.close}</button>
    </div>
    <main class="reader-content"><article id="markdown-body" class="markdown-body"></article></main>
    <footer class="reader-bottom glass text-controls">
      <button type="button" class="bottom-button" data-text-zoom="-1" aria-label="缩小">A−</button>
      <span class="bottom-info" data-text-size></span>
      <button type="button" class="bottom-button" data-text-zoom="1" aria-label="放大">A＋</button>
      <span class="control-divider"></span>
      <small class="bottom-hint">双指缩放 · 记住位置</small>
    </footer>
    <div id="drawer-root"></div>
  </div>`;
  bindReaderEvents();
  const body = document.querySelector<HTMLElement>('#markdown-body')!;
  const html = isWord ? content : await renderMarkdown(content);
  if (ticket !== renderGeneration) return;
  body.innerHTML = html;
  bindTextZoom(body, doc, state.settings.fontSize, recordPosition);
  toc = decorateRenderedMarkdown(body);
  applySearchHighlight(body, searchTerm);
  const savedScrollY = doc.progress.scrollY ?? 0;
  requestAnimationFrame(() => {
    if (ticket !== renderGeneration) return;
    if (!searchTerm) window.scrollTo(0, savedScrollY);
    restoringPosition = false;
  });
}

function bindReaderEvents(): void {
  bindCommonNav();
  document.querySelector('[data-action="toggle-mode"]')?.addEventListener('click', async () => {
    if (mode === 'edit') await flushEditor(); else recordPosition();
    mode = mode === 'read' ? 'edit' : 'read';
    render();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-action="editor-mode"]').forEach(button => {
    button.addEventListener('click', () => setEditMode(button.dataset.editorMode as EditorMode));
  });
  document.querySelector('[data-action="regex-settings"]')?.addEventListener('click', openRegexPanel);
  document.querySelector('[data-action="search"]')?.addEventListener('click', () => {
    document.querySelector('#search-bar')?.classList.add('visible');
    document.querySelector<HTMLInputElement>('#search-input')?.focus();
  });
  document.querySelector('[data-action="close-search"]')?.addEventListener('click', () => { searchTerm = ''; render(); });
  document.querySelector<HTMLInputElement>('#search-input')?.addEventListener('input', event => {
    searchTerm = (event.target as HTMLInputElement).value;
    const body = document.querySelector<HTMLElement>('#markdown-body');
    if (body) void rerenderSearch(body);
  });
  document.querySelector('[data-action="toc"]')?.addEventListener('click', openToc);
  document.querySelector<HTMLInputElement>('#doc-name')?.addEventListener('input', scheduleEditorSave);
}

async function rerenderSearch(body: HTMLElement): Promise<void> {
  const doc = currentDocument();
  if (!doc) return;
  const ticket = renderGeneration;
  const html = doc.category === 'word' ? readerContent : await renderMarkdown(readerContent);
  if (ticket !== renderGeneration || !body.isConnected) return;
  body.innerHTML = html;
  toc = decorateRenderedMarkdown(body);
  applySearchHighlight(body, searchTerm);
}

function applySearchHighlight(container: HTMLElement, term: string): void {
  if (!term.trim()) return;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement && !node.parentElement.closest('pre,code,style,script') && node.data.toLocaleLowerCase().includes(term.toLocaleLowerCase())) nodes.push(node);
  }
  nodes.forEach(node => {
    const fragment = document.createDocumentFragment();
    const expression = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
    let last = 0;
    node.data.replace(expression, (match, offset: number) => {
      fragment.append(node.data.slice(last, offset));
      const mark = document.createElement('mark'); mark.textContent = match; fragment.append(mark); last = offset + match.length; return match;
    });
    fragment.append(node.data.slice(last));
    node.replaceWith(fragment);
  });
  container.querySelector('mark')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function openToc(): void {
  const handle = openSheet(`<header class="sheet-head"><h2>目录</h2></header>
    <div class="sheet-list">${toc.length ? toc.map(entry => `<button type="button" class="sheet-list-item" data-heading="${entry.id}" style="--level:${entry.level}">${escapeHtml(entry.text)}</button>`).join('') : '<p class="sheet-empty">这篇文档还没有标题。</p>'}</div>
    <button type="button" class="sheet-cancel" data-sheet-close>关闭</button>`, { className: 'sheet-tall' });
  handle.root.querySelectorAll<HTMLButtonElement>('[data-heading]').forEach(button => button.addEventListener('click', () => {
    document.getElementById(button.dataset.heading!)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    handle.close();
  }));
}

function openPdfOutline(): void {
  if (!pdfOutline.length) return;
  const handle = openSheet(`<header class="sheet-head"><h2>大纲</h2></header>
    <div class="sheet-list">${pdfOutline.map((item, index) => `<button type="button" class="sheet-list-item" data-outline-index="${index}" style="--level:${item.depth}">${item.page ? `<small>${item.page}</small>` : ''}${escapeHtml(item.title)}</button>`).join('')}</div>
    <button type="button" class="sheet-cancel" data-sheet-close>关闭</button>`, { className: 'sheet-tall' });
  handle.root.querySelectorAll<HTMLButtonElement>('[data-outline-index]').forEach(button => button.addEventListener('click', () => {
    const item = pdfOutline[Number(button.dataset.outlineIndex)];
    handle.close();
    if (item?.page) pdfHandle?.goToPage(item.page);
  }));
}

/* ---------- Markdown editor ---------- */

function regexRuleRow(rule: MarkdownRule, index: number): string {
  const styles = markdownStyleOptions
    .map(option => `<option value="${option.value}" ${option.value === rule.style ? 'selected' : ''}>${escapeHtml(option.label)}</option>`)
    .join('');
  return `<section class="regex-rule" data-rule-row data-rule-id="${escapeHtml(rule.id)}">
    <header class="regex-rule-head"><span class="regex-rule-number">${String(index + 1).padStart(2, '0')}</span><button type="button" class="icon-button regex-rule-delete" data-delete-rule="${index}" aria-label="删除规则 ${escapeHtml(rule.name || '未命名规则')}">${icons.trash}</button></header>
    <label class="regex-field"><span>规则名称</span><input data-rule-name value="${escapeHtml(rule.name)}" maxlength="80" autocomplete="off" placeholder="例如：加粗"></label>
    <label class="regex-field"><span>渲染样式</span><select data-rule-style>${styles}</select></label>
    <label class="regex-field"><span>正则表达式</span><textarea data-rule-pattern rows="2" spellcheck="false" autocapitalize="off" autocorrect="off" placeholder="(?&lt;content&gt;...)">${escapeHtml(rule.pattern)}</textarea></label>
    <p class="regex-error" data-rule-error hidden></p>
  </section>`;
}

function collectRegexRules(root: HTMLElement): MarkdownRule[] {
  return [...root.querySelectorAll<HTMLElement>('[data-rule-row]')].map((row, index) => ({
    id: row.dataset.ruleId || `rule-${Date.now().toString(36)}-${index}`,
    name: row.querySelector<HTMLInputElement>('[data-rule-name]')?.value.trim() || '未命名规则',
    style: (row.querySelector<HTMLSelectElement>('[data-rule-style]')?.value || 'bold') as MarkdownRuleStyle,
    pattern: row.querySelector<HTMLTextAreaElement>('[data-rule-pattern]')?.value ?? ''
  }));
}

function openRegexPanel(): void {
  if (mode !== 'edit' || !markdownEditor) return;
  (document.activeElement as HTMLElement | null)?.blur();
  const handle = openSheet(`<header class="regex-panel-head"><div><small>Markdown 编辑</small><h2 id="regex-panel-title">正则规则</h2></div><button type="button" class="icon-button" data-close-regex aria-label="关闭">${icons.close}</button></header>
    <div class="regex-panel-body">
      <p class="regex-help">规则逐行匹配当前文档，只填表达式本体，不需要 /.../。使用命名分组 <code>(?&lt;content&gt;...)</code> 指定要显示并套用样式的内容；匹配范围内 content 之外的符号会在即时渲染中隐身、在源码模式中高亮。没有 content 分组时，整段匹配都会套用样式且不隐藏符号。围栏代码块规则匹配 <code>\`\`\`</code> 或 <code>~~~</code> 行，中间内容自动按代码块渲染。</p>
      <div id="regex-rule-list" class="regex-rule-list"></div>
      <button type="button" class="regex-add" data-add-rule>${icons.plus}<span>新增规则</span></button>
    </div>
    <footer class="regex-panel-foot"><button type="button" class="regex-reset" data-reset-rules>恢复默认</button><button type="button" class="regex-save" data-save-rules>保存并应用</button></footer>`, { className: 'regex-sheet' });
  const root = handle.root;
  const list = root.querySelector<HTMLElement>('#regex-rule-list')!;
  const renderList = (rules: readonly MarkdownRule[]): void => {
    list.innerHTML = rules.length
      ? rules.map((rule, index) => regexRuleRow(rule, index)).join('')
      : '<p class="regex-empty">还没有规则，点击「新增规则」开始配置。</p>';
  };
  root.querySelectorAll('[data-close-regex]').forEach(element => element.addEventListener('click', () => handle.close()));
  list.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-delete-rule]');
    if (!button) return;
    const rules = collectRegexRules(root);
    rules.splice(Number(button.dataset.deleteRule), 1);
    renderList(rules);
  });
  root.querySelector('[data-add-rule]')?.addEventListener('click', () => {
    const rules = collectRegexRules(root);
    rules.push(newMarkdownRule());
    renderList(rules);
    const last = list.querySelector<HTMLElement>('.regex-rule:last-child');
    last?.scrollIntoView({ block: 'nearest' });
    last?.querySelector<HTMLInputElement>('[data-rule-name]')?.focus();
  });
  root.querySelector('[data-reset-rules]')?.addEventListener('click', () => {
    renderList(cloneDefaultMarkdownRules());
    showToast('已载入默认规则，点击「保存并应用」后生效。');
  });
  root.querySelector('[data-save-rules]')?.addEventListener('click', async event => {
    const rules = collectRegexRules(root);
    const rows = [...root.querySelectorAll<HTMLElement>('[data-rule-row]')];
    let firstInvalid: HTMLElement | undefined;
    rows.forEach((row, index) => {
      const rule = rules[index];
      const error = rule ? markdownRuleError(rule) : '规则数据缺失。';
      const errorBox = row.querySelector<HTMLElement>('[data-rule-error]');
      const pattern = row.querySelector<HTMLTextAreaElement>('[data-rule-pattern]');
      row.classList.toggle('invalid', Boolean(error));
      if (errorBox) { errorBox.textContent = error ?? ''; errorBox.hidden = !error; }
      pattern?.setAttribute('aria-invalid', String(Boolean(error)));
      if (error && !firstInvalid) firstInvalid = pattern ?? row;
    });
    if (firstInvalid) {
      firstInvalid.focus();
      showToast('请先修正标红的正则表达式。');
      return;
    }
    const button = event.currentTarget as HTMLButtonElement;
    button.disabled = true;
    state.markdownRules = rules;
    persistSettings();
    markdownEditor?.setRules(state.markdownRules);
    handle.close();
    showToast('正则规则已保存并应用。');
  });
  renderList(state.markdownRules);
}

function scheduleEditorSave(): void {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    if (markdownEditor?.composing) { scheduleEditorSave(); return; }
    void flushEditor();
  }, 450);
}

function setEditMode(next: EditorMode): void {
  if (editMode === next) return;
  editMode = next;
  markdownEditor?.setMode(next);
  document.querySelectorAll<HTMLButtonElement>('[data-action="editor-mode"]').forEach(button => {
    const active = button.dataset.editorMode === next;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const label = document.querySelector<HTMLElement>('#editor-mode-label');
  if (label) label.textContent = next === 'live' ? '即时渲染' : '源码模式';
  const subtitle = document.querySelector<HTMLElement>('.reader-title small');
  if (subtitle) subtitle.textContent = `正在编辑 · ${next === 'live' ? '即时渲染' : '源码模式'}`;
  markdownEditor?.focus();
}

async function flushEditor(): Promise<void> {
  const doc = currentDocument();
  const editor = markdownEditor;
  const nameInput = document.querySelector<HTMLInputElement>('#doc-name');
  if (!doc || !editor || !nameInput) return;
  const content = editor.getValue();
  doc.name = normalizeName(nameInput.value, doc.ext);
  doc.updatedAt = new Date().toISOString();
  doc.sizeBytes = new Blob([content]).size;
  doc.lineCount = content.split('\n').length;
  doc.wordCount = plainTextFromMarkdown(content).length;
  try {
    await saveDocumentContent(doc.id, content);
    saveMetadata(state);
  } catch { showToast('保存失败，本机空间可能不足，请先不要关闭文档。'); }
}

/* ---------- Native share & lifecycle ---------- */

async function drainNativeFiles(): Promise<void> {
  if (!ready || !Capacitor.isNativePlatform()) return;
  const { files } = await ReaderFiles.drainFiles();
  if (!files.length) return;
  for (const file of files) {
    try {
      if (file.error) throw new Error(file.error);
      if (file.content != null) await createTextDocument(file.name || '打开的文档.md', file.content, false);
      else if (file.base64) {
        const binary = atob(file.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        await importOne(file.name || '打开的文档', bytes.buffer);
      }
    } catch (error) { showToast(errorMessage(error)); }
  }
  if (view === 'library') renderLibrary();
}

window.addEventListener('scroll', () => {
  if (!ready || restoringPosition) return;
  const doc = currentDocument();
  if (view === 'reader' && mode === 'read' && doc && (doc.type === 'text' || doc.type === 'docx') && doc.category !== 'csv') {
    doc.progress.scrollY = window.scrollY;
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    doc.progress.percent = Math.min(1, Math.max(0, window.scrollY / max));
  }
  window.clearTimeout(progressTimer);
  progressTimer = window.setTimeout(recordPosition, 350);
}, { passive: true });

window.addEventListener('pagehide', () => { if (ready) { void flushEditor(); recordPosition(); } });
document.addEventListener('visibilitychange', () => { if (ready && document.visibilityState === 'hidden') { void flushEditor(); recordPosition(); } });

window.addEventListener('markdown-file-opened', event => {
  const detail = (event as CustomEvent<{ name?: string; content?: string }>).detail;
  if (detail?.content != null) void createTextDocument(detail.name || '打开的文档.md', detail.content).catch(error => showToast(errorMessage(error)));
});

async function initialize(): Promise<void> {
  fileInput.accept = ACCEPT_ATTRIBUTE;
  state = await loadState();
  if (!state.documents.length) {
    const content = SAMPLE;
    const format = classifyFile('欢迎使用轻阅.md');
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const welcome: DocumentMeta = {
      id, name: '欢迎使用轻阅.md', ext: format.ext, category: format.category, type: 'text', language: format.language,
      sizeBytes: new Blob([content]).size, lineCount: content.split('\n').length, wordCount: plainTextFromMarkdown(content).length,
      contentRef: `documents:${id}`, createdAt: now, updatedAt: now, lastOpenedAt: now, progress: { percent: 0 }
    };
    await saveDocumentContent(id, content);
    state.documents = [welcome];
    state.currentId = welcome.id;
    persistSettings();
  }
  render();
  ready = true;
  if (Capacitor.isNativePlatform()) {
    await ReaderFiles.addListener('fileReady', () => { void drainNativeFiles(); });
    await drainNativeFiles();
  }
}

void initialize().catch(() => {
  app.innerHTML = '<div class="app-shell"><section class="reserved-card" style="margin-top:40px"><h2>本机存储暂时不可用</h2><p>请检查设备空间后重新打开。已有文件不会被自动清除。</p></section></div>';
});
