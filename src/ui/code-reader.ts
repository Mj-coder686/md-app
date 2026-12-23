import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import json from 'highlight.js/lib/languages/json';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import xml from 'highlight.js/lib/languages/xml';
import python from 'highlight.js/lib/languages/python';
import java from 'highlight.js/lib/languages/java';
import sql from 'highlight.js/lib/languages/sql';
import yaml from 'highlight.js/lib/languages/yaml';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import ruby from 'highlight.js/lib/languages/ruby';
import php from 'highlight.js/lib/languages/php';
import kotlin from 'highlight.js/lib/languages/kotlin';
import swift from 'highlight.js/lib/languages/swift';
import csharp from 'highlight.js/lib/languages/csharp';
import type { AppSettings, DocumentMeta } from '../types';
import { CATEGORY_LABELS, formatSize } from '../formats';
import { analyzeCode, type CodeModel, type FoldRange } from '../parsers/code';
import { analyzeStructured } from '../parsers/structured';
import { icons } from './icons';
import { escapeHtml, openSheet, showToast } from './sheets';

for (const [name, definition] of Object.entries({
  javascript, typescript, json, bash, css, xml, python, java, sql, yaml,
  c, cpp, go, rust, ruby, php, kotlin, swift, csharp
})) hljs.registerLanguage(name, definition);

const CHUNK_LINES = 800;
const HIGHLIGHT_LIMIT = 180_000;

export interface CodeReaderOptions {
  doc: DocumentMeta;
  content: string;
  settings: AppSettings;
  onSettingsChange: () => void;
}

export interface CodeReaderHandle {
  destroy: () => void;
}

interface OpenTag { name: string; open: string }

/** Splits highlighted HTML into balanced per-line fragments so each line can be folded/hidden. */
function splitHighlightedLines(html: string): string[] {
  const root = document.createElement('div');
  root.innerHTML = html;
  const lines: string[] = [''];
  const stack: OpenTag[] = [];
  const closers = (): string => stack.slice().reverse().map(tag => `</${tag.name}>`).join('');
  const openers = (): string => stack.map(tag => tag.open).join('');
  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const parts = (node as Text).data.split('\n');
      parts.forEach((part, index) => {
        if (index > 0) {
          lines[lines.length - 1] += closers();
          lines.push(openers());
        }
        lines[lines.length - 1] += escapeHtml(part);
      });
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      const tag = el.tagName.toLowerCase();
      const openTag = `<${tag}${el.className ? ` class="${escapeHtml(el.className)}"` : ''}>`;
      lines[lines.length - 1] += openTag;
      stack.push({ name: tag, open: openTag });
      el.childNodes.forEach(walk);
      lines[lines.length - 1] += `</${tag}>`;
      stack.pop();
    }
  };
  root.childNodes.forEach(walk);
  return lines;
}

function highlightLines(text: string, language: string): string[] {
  if (language !== 'plaintext' && text.length <= HIGHLIGHT_LIMIT && hljs.getLanguage(language)) {
    try {
      return splitHighlightedLines(hljs.highlight(text, { language, ignoreIllegals: true }).value);
    } catch { /* fall back to plain text */ }
  }
  return text.split('\n').map(escapeHtml);
}

function analyze(text: string, doc: DocumentMeta): CodeModel {
  const language = doc.language ?? 'plaintext';
  if (doc.category === 'json' || doc.category === 'yaml' || language === 'xml') {
    return analyzeStructured(text, doc.category === 'json' ? 'json' : doc.category === 'yaml' ? 'yaml' : 'xml');
  }
  return analyzeCode(text, language);
}

export function mountCodeReader(root: HTMLElement, options: CodeReaderOptions): CodeReaderHandle {
  const { doc, content, settings } = options;
  const language = doc.language ?? 'plaintext';
  const model = analyze(content, doc);
  const highlighted = highlightLines(content, language);
  const foldByStart = new Map<number, FoldRange>();
  for (const fold of model.folds) {
    const previous = foldByStart.get(fold.startLine);
    if (!previous || fold.endLine > previous.endLine) foldByStart.set(fold.startLine, fold);
  }
  const closedFolds = new Set<number>();
  let rendered = 0;
  let destroyed = false;
  let flashTimer = 0;
  const label = doc.category === 'code' ? `代码${doc.language ? ` · ${doc.language}` : ''}` : CATEGORY_LABELS[doc.category];
  const subtitle = `${label} · ${model.lineCount} 行 · ${formatSize(doc.sizeBytes)}`;

  root.innerHTML = `<div class="reader-shell code-shell">
    <header class="reader-bar glass">
      <button type="button" class="icon-button" data-view="library" aria-label="返回">${icons.back}</button>
      <div class="reader-title"><strong>${escapeHtml(doc.name)}</strong><small>${escapeHtml(subtitle)}</small></div>
      <div class="reader-tools">
        ${model.outline.length ? `<button type="button" class="icon-button" data-action="outline" aria-label="大纲">${icons.toc}</button>` : ''}
        <button type="button" class="icon-button" data-action="copy" aria-label="复制全部内容">${icons.copy}</button>
      </div>
    </header>
    <main class="reader-content">
      <div class="code-view ${settings.code.wrap ? 'wrap' : ''} ${settings.code.lineNumbers ? '' : 'no-ln'}" id="code-view">
        <div id="code-lines"></div>
        <button type="button" class="code-more" data-more hidden></button>
      </div>
    </main>
    <footer class="reader-bottom glass">
      <button type="button" class="bottom-button" data-code-zoom="-1" aria-label="缩小字号">A−</button>
      <span class="bottom-info" data-code-size>${settings.code.fontSize}px</span>
      <button type="button" class="bottom-button" data-code-zoom="1" aria-label="放大字号">A＋</button>
      <span class="control-divider"></span>
      <button type="button" class="bottom-button ${settings.code.lineNumbers ? 'active' : ''}" data-code-toggle="lineNumbers" aria-pressed="${settings.code.lineNumbers}">行号</button>
      <button type="button" class="bottom-button ${settings.code.wrap ? 'active' : ''}" data-code-toggle="wrap" aria-pressed="${settings.code.wrap}">换行</button>
    </footer>
  </div>`;

  const view = root.querySelector<HTMLElement>('#code-view')!;
  const linesHost = root.querySelector<HTMLElement>('#code-lines')!;
  const moreButton = root.querySelector<HTMLButtonElement>('[data-more]')!;

  function lineHtml(number: number): string {
    const fold = foldByStart.get(number);
    return `<div class="code-line${fold ? ' fold-start' : ''}" data-line="${number}"><span class="ln">${number}</span>${fold ? `<button type="button" class="fold-toggle" data-fold="${number}" aria-label="折叠第 ${number} 行" aria-expanded="true">▾</button>` : '<span class="fold-toggle" aria-hidden="true"></span>'}<code>${highlighted[number - 1] ?? ''}</code></div>`;
  }

  function applyFolds(): void {
    const diff = new Int32Array(model.lineCount + 3);
    for (const start of closedFolds) {
      const fold = foldByStart.get(start);
      if (!fold) continue;
      diff[fold.startLine + 1]++;
      diff[fold.endLine + 1]--;
    }
    let depth = 0;
    const hidden = new Uint8Array(model.lineCount + 2);
    for (let number = 1; number <= model.lineCount; number++) {
      depth += diff[number];
      hidden[number] = depth > 0 ? 1 : 0;
    }
    linesHost.querySelectorAll<HTMLElement>('.code-line').forEach(el => {
      el.classList.toggle('fold-hidden', hidden[Number(el.dataset.line)] === 1);
    });
    linesHost.querySelectorAll<HTMLButtonElement>('.fold-toggle[data-fold]').forEach(button => {
      const closed = closedFolds.has(Number(button.dataset.fold));
      button.textContent = closed ? '▸' : '▾';
      button.setAttribute('aria-expanded', String(!closed));
    });
  }

  function renderChunk(): void {
    const until = Math.min(model.lineCount, rendered + CHUNK_LINES);
    let html = '';
    for (let number = rendered + 1; number <= until; number++) html += lineHtml(number);
    linesHost.insertAdjacentHTML('beforeend', html);
    rendered = until;
    const remaining = model.lineCount - rendered;
    moreButton.hidden = remaining <= 0;
    if (remaining > 0) moreButton.textContent = `显示更多（剩余 ${remaining} 行）`;
    applyFolds();
  }

  function ensureLines(until: number): void {
    while (rendered < until && rendered < model.lineCount) renderChunk();
  }

  function scrollToLine(line: number): void {
    ensureLines(line);
    for (const start of [...closedFolds]) {
      const fold = foldByStart.get(start);
      if (fold && line > fold.startLine && line <= fold.endLine) closedFolds.delete(start);
    }
    applyFolds();
    const el = linesHost.querySelector<HTMLElement>(`.code-line[data-line="${line}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('line-flash');
    window.clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => el.classList.remove('line-flash'), 1200);
  }

  function openOutline(): void {
    const handle = openSheet(`<header class="sheet-head"><h2>大纲</h2></header>
      <div class="sheet-list">${model.outline.map(entry => `<button type="button" class="sheet-list-item" data-line="${entry.line}" style="--level:${entry.level}"><small>${entry.line}</small>${escapeHtml(entry.title)}</button>`).join('')}</div>
      <button type="button" class="sheet-cancel" data-sheet-close>关闭</button>`, { className: 'sheet-tall' });
    handle.root.querySelectorAll<HTMLButtonElement>('[data-line]').forEach(button => button.addEventListener('click', () => {
      handle.close();
      scrollToLine(Number(button.dataset.line));
    }));
  }

  async function copyAll(): Promise<void> {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(content);
      else throw new Error('clipboard unavailable');
    } catch {
      const area = document.createElement('textarea');
      area.value = content;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      try { document.execCommand('copy'); } catch { /* best effort */ }
      area.remove();
    }
    showToast('已复制全部内容');
  }

  root.querySelector('[data-action="outline"]')?.addEventListener('click', openOutline);
  root.querySelector('[data-action="copy"]')?.addEventListener('click', () => { void copyAll(); });
  root.querySelector('[data-more]')!.addEventListener('click', renderChunk);
  linesHost.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.fold-toggle[data-fold]');
    if (!button) return;
    const number = Number(button.dataset.fold);
    if (closedFolds.has(number)) closedFolds.delete(number); else closedFolds.add(number);
    applyFolds();
  });
  root.querySelectorAll<HTMLButtonElement>('[data-code-zoom]').forEach(button => button.addEventListener('click', () => {
    settings.code.fontSize = Math.min(20, Math.max(11, settings.code.fontSize + Number(button.dataset.codeZoom)));
    options.onSettingsChange();
    const label = root.querySelector('[data-code-size]');
    if (label) label.textContent = `${settings.code.fontSize}px`;
  }));
  root.querySelectorAll<HTMLButtonElement>('[data-code-toggle]').forEach(button => button.addEventListener('click', () => {
    const key = button.dataset.codeToggle as 'lineNumbers' | 'wrap';
    settings.code[key] = !settings.code[key];
    const active = settings.code[key];
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    if (key === 'lineNumbers') view.classList.toggle('no-ln', !active);
    else view.classList.toggle('wrap', active);
    options.onSettingsChange();
  }));

  renderChunk();
  return { destroy: () => { destroyed = true; window.clearTimeout(flashTimer); if (destroyed) return; } };
}
