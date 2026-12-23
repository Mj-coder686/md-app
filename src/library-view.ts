import type { DocumentKind, MarkdownDocument, SortMode, ViewLayout } from './types';

const labels: Record<DocumentKind, string> = {
  md: 'MD', pdf: 'PDF', word: 'Word', csv: 'CSV', tsv: 'TSV', excel: 'Excel',
  txt: 'TXT', json: 'JSON', yaml: 'YAML', xml: 'XML', code: '代码', epub: 'EPUB'
};

const categoryLabels: Record<DocumentKind | 'all', string> = {
  all: '全部', ...labels
};

const badgeConfig: Record<DocumentKind, { symbol: string; label: string }> = {
  md: { symbol: '#', label: 'MD' },
  csv: { symbol: '▦', label: 'CSV' },
  tsv: { symbol: '▦', label: 'TSV' },
  excel: { symbol: 'X', label: 'Excel' },
  pdf: { symbol: '▤', label: 'PDF' },
  word: { symbol: 'W', label: 'Word' },
  json: { symbol: '{}', label: 'JSON' },
  yaml: { symbol: '≡', label: 'YAML' },
  txt: { symbol: '≡', label: 'TXT' },
  code: { symbol: '</>', label: '代码' },
  xml: { symbol: '</>', label: 'XML' },
  epub: { symbol: 'E', label: 'EPUB' }
};

const searchIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';
const moreIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg>';
let librarySearch = '';

function escape(value: string): string {
  return value.replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]!);
}

function formatSize(doc: MarkdownDocument): string {
  if (doc.kind === 'pdf' && !doc.data && !doc.content) return '离线文件';
  const bytes = doc.data?.byteLength ?? new TextEncoder().encode(doc.content ?? '').byteLength;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readingStatus(doc: MarkdownDocument): string {
  if (doc.kind === 'pdf' && doc.pageCount) return `${doc.page ?? 1}/${doc.pageCount} 页`;
  return (doc.scrollY ?? 0) > 0 ? '已记住位置' : '未读';
}

function sortDocuments(docs: MarkdownDocument[], sortMode: SortMode): MarkdownDocument[] {
  const sorted = [...docs];
  switch (sortMode) {
    case 'time': return sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    case 'name': return sorted.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    case 'format': return sorted.sort((a, b) => {
      const kindA = a.kind ?? 'md';
      const kindB = b.kind ?? 'md';
      return labels[kindA].localeCompare(labels[kindB]) || b.updatedAt.localeCompare(a.updatedAt);
    });
    default: return sorted;
  }
}

function setFabOpen(open: boolean): void {
  const fab = document.querySelector<HTMLButtonElement>('.library-fab');
  const sheet = document.querySelector<HTMLElement>('.fab-sheet');
  const backdrop = document.querySelector<HTMLElement>('.fab-backdrop');
  if (!fab || !sheet || !backdrop) return;
  fab.setAttribute('aria-expanded', String(open));
  sheet.hidden = !open;
  backdrop.hidden = !open;
  if (open) sheet.querySelector<HTMLButtonElement>('button')?.focus();
}

function applyLibrarySearch(): void {
  const query = librarySearch.trim().toLocaleLowerCase();
  let visible = 0;
  document.querySelectorAll<HTMLElement>('[data-library-document]').forEach(row => {
    const matches = !query || (row.dataset.searchName ?? '').includes(query);
    row.hidden = !matches;
    if (matches) visible += 1;
  });
  const empty = document.querySelector<HTMLElement>('[data-search-empty]');
  if (empty) empty.hidden = !query || visible > 0;
}

if (typeof document !== 'undefined') {
  document.addEventListener('input', event => {
    const input = (event.target as HTMLElement).closest<HTMLInputElement>('[data-library-search]');
    if (!input) return;
    librarySearch = input.value;
    applyLibrarySearch();
  });
  document.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    const control = target.closest<HTMLElement>('[data-library-action]');
    const action = control?.dataset.libraryAction;
    if (action === 'search') {
      const input = document.querySelector<HTMLInputElement>('[data-library-search]');
      input?.focus();
      input?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } else if (action === 'toggle-fab') {
      setFabOpen(control?.getAttribute('aria-expanded') !== 'true');
    } else if (action === 'close-fab') {
      setFabOpen(false);
    }
    if (target.closest('.fab-sheet [data-action]')) setFabOpen(false);
    const menuOpen = target.closest<HTMLElement>('[data-menu-open]');
    if (menuOpen) menuOpen.closest('.document-row')?.querySelector<HTMLButtonElement>('.document-open')?.click();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') setFabOpen(false);
  });
}

export function libraryView(
  docs: MarkdownDocument[], allDocs: MarkdownDocument[], category: 'all' | DocumentKind,
  recent: MarkdownDocument | undefined, icons: Record<string, string>, relative: (date: string) => string,
  sortMode: SortMode = 'time', viewLayout: ViewLayout = 'grid'
): string {
  const categories: Array<DocumentKind | 'all'> = ['all', 'md', 'csv', 'excel', 'pdf', 'word', 'json', 'yaml', 'txt', 'code', 'tsv', 'xml', 'epub'];
  const sortedDocs = sortDocuments(docs, sortMode);
  const query = librarySearch.trim().toLocaleLowerCase();
  const visibleCount = sortedDocs.filter(doc => !query || doc.name.toLocaleLowerCase().includes(query)).length;
  const heading = category === 'all' ? (recent ? '最近阅读' : '全部文档') : `${categoryLabels[category]} 文档`;

  return `<div class="app-shell library-shell ios-library">
    <header class="ios-nav">
      <div class="ios-title"><h1>文档</h1><span>轻阅</span></div>
      <div class="ios-nav-actions">
        <button class="icon-button" data-library-action="search" aria-label="搜索本地文档">${searchIcon}</button>
        <button class="icon-button" data-view="settings" aria-label="设置">${icons.settings}</button>
      </div>
    </header>

    <label class="library-search-box">
      ${searchIcon}
      <input type="search" data-library-search placeholder="搜索本地文档..." value="${escape(librarySearch)}" autocomplete="off">
    </label>

    <nav class="library-tabs" aria-label="文档类型">
      <div class="tabs-scroll">
        ${categories.map(kind => {
          const count = allDocs.filter(doc => kind === 'all' || (doc.kind ?? 'md') === kind).length;
          return `<button data-category="${kind}" class="tab-pill ${category === kind ? 'active' : ''}" aria-pressed="${category === kind}" aria-label="${categoryLabels[kind]}，${count} 份文档">${categoryLabels[kind]}</button>`;
        }).join('')}
      </div>
    </nav>

    <section class="recent-group" data-view-layout="${viewLayout}">
      <header class="recent-header">
        <h2>${heading}</h2>
        <div class="recent-actions">
          <select class="sort-select" data-sort aria-label="文档排序">
            <option value="time" ${sortMode === 'time' ? 'selected' : ''}>按时间</option>
            <option value="name" ${sortMode === 'name' ? 'selected' : ''}>按名称</option>
            <option value="format" ${sortMode === 'format' ? 'selected' : ''}>按格式</option>
          </select>
          <button class="view-all" data-category="all">查看全部</button>
        </div>
      </header>

      <main class="document-list ios-document-list">
        ${sortedDocs.length ? sortedDocs.map(doc => {
          const kind = doc.kind ?? 'md';
          const badge = badgeConfig[kind];
          const matches = !query || doc.name.toLocaleLowerCase().includes(query);
          return `<div class="document-row" data-library-document data-search-name="${escape(doc.name.toLocaleLowerCase())}" ${matches ? '' : 'hidden'}>
            <button class="document-open" data-open-doc="${doc.id}" aria-label="打开 ${escape(doc.name)}">
              <span class="format-badge format-${kind}" aria-hidden="true"><strong>${escape(badge.symbol)}</strong><small>${escape(badge.label)}</small></span>
              <span class="document-copy"><strong>${escape(doc.name)}</strong><small>${relative(doc.updatedAt)} · ${formatSize(doc)} · ${readingStatus(doc)}</small></span>
            </button>
            <details class="document-actions">
              <summary aria-label="${escape(doc.name)} 的更多操作">${moreIcon}</summary>
              <div class="document-menu">
                <button data-menu-open>打开文档</button>
                <button data-action="open-file">导入其他文档</button>
              </div>
            </details>
          </div>`;
        }).join('') : `<div class="empty-library">
          <span>${icons.folder}</span>
          <h3>还没有${category === 'all' ? '' : categoryLabels[category]}文档</h3>
          <p>导入手机里的文件，离线也能随时阅读。</p>
          <button class="empty-open" data-action="open-file">导入本地文件 ${icons.plus}</button>
        </div>`}
        ${sortedDocs.length ? `<div class="search-empty" data-search-empty ${query && visibleCount === 0 ? '' : 'hidden'}><strong>没有匹配的文档</strong><span>试试其他文件名或文档格式。</span></div>` : ''}
      </main>
    </section>

    <footer class="library-footer">只在你的设备里，安静阅读。</footer>

    <button class="library-fab" data-library-action="toggle-fab" aria-expanded="false" aria-controls="fab-sheet" aria-label="添加文档">${icons.plus}</button>
    <div class="fab-backdrop" data-library-action="close-fab" hidden></div>
    <section id="fab-sheet" class="fab-sheet" aria-label="添加文档" hidden>
      <div class="sheet-handle" aria-hidden="true"></div>
      <h2>添加文档</h2>
      <button data-action="open-file"><span class="sheet-action-icon">${icons.folder}</span><span><strong>导入本地文件</strong><small>MD、PDF、Word、表格与代码</small></span>${icons.chevron}</button>
      <button data-action="new-doc"><span class="sheet-action-icon">${icons.edit}</span><span><strong>新建 Markdown</strong><small>从一份空白文档开始</small></span>${icons.chevron}</button>
      <button data-action="open-file"><span class="sheet-action-icon">${icons.plus}</span><span><strong>批量导入</strong><small>一次选择多份本地文档</small></span>${icons.chevron}</button>
    </section>
    <div id="toast" class="toast"></div>
  </div>`;
}
