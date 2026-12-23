import { CATEGORY_LABELS, CATEGORY_ORDER, formatSize, safeClassify } from '../formats';
import type { LibraryResult } from '../library-query';
import type { DocumentMeta, LibraryQuery } from '../types';
import { icons } from './icons';
import { escapeHtml } from './sheets';

export function formatRelative(iso: string): string {
  const difference = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(difference)) return '';
  if (difference < 60_000) return '刚刚';
  if (difference < 3_600_000) return `${Math.floor(difference / 60_000)} 分钟前`;
  if (difference < 86_400_000) return `${Math.floor(difference / 3_600_000)} 小时前`;
  if (difference < 604_800_000) return `${Math.floor(difference / 86_400_000)} 天前`;
  return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' }).format(new Date(iso));
}

export function badge(doc: DocumentMeta): string {
  const format = safeClassify(doc.name);
  const label = format?.badge ?? CATEGORY_LABELS[doc.category] ?? doc.ext.toUpperCase();
  const glyph = format?.glyph;
  return `<span class="doc-badge badge-${doc.category}" aria-hidden="true">${glyph ? `<i>${escapeHtml(glyph)}</i>` : ''}<b>${escapeHtml(label)}</b></span>`;
}

function subtitle(doc: DocumentMeta): string {
  const parts = [formatRelative(doc.lastOpenedAt), formatSize(doc.sizeBytes)];
  const progress = doc.progress;
  if (doc.category === 'pdf' && doc.pageCount) parts.push(`进度 ${progress.page ?? 1}/${doc.pageCount} 页`);
  else if (doc.category === 'csv' && doc.rowCount != null) parts.push(`${doc.rowCount} 行`);
  else if (doc.category === 'excel') parts.push('解析接口已预留');
  else if (doc.category === 'code' && doc.language) parts.push(doc.language);
  if (doc.category !== 'pdf' && doc.category !== 'excel' && progress.percent > 0.005) parts.push(`已读 ${Math.round(progress.percent * 100)}%`);
  return parts.filter(Boolean).join(' · ');
}

function row(doc: DocumentMeta): string {
  return `<li class="doc-item">
    <button type="button" class="doc-open" data-open-doc="${doc.id}" aria-label="打开 ${escapeHtml(doc.name)}">
      ${badge(doc)}
      <span class="doc-text"><strong>${escapeHtml(doc.name)}</strong><small>${escapeHtml(subtitle(doc))}</small></span>
    </button>
    <button type="button" class="doc-more" data-doc-menu="${doc.id}" aria-label="${escapeHtml(doc.name)} 的更多操作">${icons.more}</button>
  </li>`;
}

const sortLabels: Array<{ value: LibraryQuery['sort']; label: string }> = [
  { value: 'recent', label: '最近打开' },
  { value: 'name', label: '名称' },
  { value: 'size', label: '大小' },
  { value: 'type', label: '类型' }
];

export interface LibraryViewInput {
  result: LibraryResult;
  query: LibraryQuery;
  expanded: boolean;
  documentCount: number;
}

export function libraryResultsView({ result, query, expanded, documentCount }: LibraryViewInput): string {
  const filtering = Boolean(query.search.trim()) || query.category !== 'all';
  const collapsed = !expanded && !filtering;
  const items = collapsed ? result.items.slice(0, 5) : result.items;
  const title = query.search.trim() ? '搜索结果' : query.category === 'all' ? '最近阅读' : `${CATEGORY_LABELS[query.category]} 文档`;
  return `<section id="library-results" class="recent-card">
    <header class="recent-head">
      <h2>${title}</h2>
      ${documentCount ? `<button type="button" class="link-button" data-action="toggle-expand">${collapsed ? '查看全部' : '收起'}</button>` : ''}
    </header>
    ${!collapsed && documentCount ? `<div class="sort-row">${sortLabels.map(option => `<button type="button" class="sort-chip ${query.sort === option.value ? 'active' : ''}" data-sort="${option.value}">${option.label}</button>`).join('')}</div>` : ''}
    ${items.length ? `<ul class="doc-list">${items.map(row).join('')}</ul>` : `
      <div class="empty-library">
        <span class="empty-icon">${documentCount ? icons.search : icons.folder}</span>
        <h3>${documentCount ? '没有匹配的文档' : '从一份文档开始'}</h3>
        <p>${documentCount ? '换个关键词或分类试试。' : '导入手机里的 PDF、Word、Markdown、CSV、JSON 等文件，<br>全部保存在本机，离线也能阅读。'}</p>
        ${documentCount ? '' : `<button type="button" class="primary-button" data-action="import">${icons.plus}<span>导入本地文件</span></button>`}
      </div>`}
  </section>`;
}

export function libraryView(input: LibraryViewInput): string {
  const { result, query } = input;
  return `<div class="app-shell library-shell">
    <header class="library-nav">
      <div class="nav-top">
        <span class="nav-caption" aria-hidden="true"></span>
        <div class="nav-actions">
          <button type="button" class="icon-button" data-action="focus-search" aria-label="搜索">${icons.search}</button>
          <button type="button" class="icon-button" data-view="settings" aria-label="设置">${icons.settings}</button>
        </div>
      </div>
      <div class="nav-title"><h1>文档</h1><span class="brand-sub">轻阅</span></div>
      <label class="search-capsule">${icons.search}<input id="library-search" type="search" placeholder="搜索本地文档..." value="${escapeHtml(query.search)}" autocomplete="off" aria-label="搜索本地文档"></label>
    </header>
    <div class="chips-wrap">
      <nav class="category-chips" aria-label="文档分类">
        ${CATEGORY_ORDER.map(category => `<button type="button" data-category="${category}" class="chip ${query.category === category ? 'active' : ''}" aria-pressed="${query.category === category}">${CATEGORY_LABELS[category]}<small>${result.counts[category]}</small></button>`).join('')}
      </nav>
      <span class="chips-fade" aria-hidden="true"></span>
    </div>
    ${libraryResultsView(input)}
    <button type="button" class="fab" data-action="fab" aria-label="导入或新建文档">${icons.plus}</button>
    <footer class="library-footer">只在你的设备里，安静阅读。</footer>
  </div>`;
}
