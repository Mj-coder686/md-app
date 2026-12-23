import type { MarkdownDocument, DocumentKind, ReaderSettings } from './types';
import hljs from 'highlight.js/lib/core';
import json from 'highlight.js/lib/languages/json';
import yaml from 'highlight.js/lib/languages/yaml';
import xml from 'highlight.js/lib/languages/xml';
import python from 'highlight.js/lib/languages/python';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import css from 'highlight.js/lib/languages/css';
import scss from 'highlight.js/lib/languages/scss';
import sql from 'highlight.js/lib/languages/sql';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import php from 'highlight.js/lib/languages/php';
import ruby from 'highlight.js/lib/languages/ruby';
import swift from 'highlight.js/lib/languages/swift';
import kotlin from 'highlight.js/lib/languages/kotlin';
import dart from 'highlight.js/lib/languages/dart';
import plaintext from 'highlight.js/lib/languages/plaintext';

hljs.registerLanguage('json', json);
hljs.registerLanguage('yaml', yaml);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('html', xml);
hljs.registerLanguage('python', python);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('css', css);
hljs.registerLanguage('scss', scss);
hljs.registerLanguage('sass', scss);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('c', c);
hljs.registerLanguage('cpp', cpp);
hljs.registerLanguage('go', go);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('php', php);
hljs.registerLanguage('ruby', ruby);
hljs.registerLanguage('swift', swift);
hljs.registerLanguage('kotlin', kotlin);
hljs.registerLanguage('dart', dart);
hljs.registerLanguage('plaintext', plaintext);

/** A foldable block: hides 0-based lines `start + 1` … `end` (inclusive), keeping `start` visible. */
export interface FoldRange {
  start: number;
  end: number;
}

export type FoldStrategy = 'brace' | 'indent' | 'markup' | 'bash' | 'sql' | 'none';

export interface SyntaxConfig {
  lineComments: string[];
  blockComment: boolean;
  quotes: string[];
  /** `#` only starts a comment at a word boundary, so bash `${#var}` is not blanked. */
  hashBoundary?: boolean;
}

const SYNTAX: Record<string, SyntaxConfig> = {
  javascript: { lineComments: ['//'], blockComment: true, quotes: ["'", '"', '`'] },
  typescript: { lineComments: ['//'], blockComment: true, quotes: ["'", '"', '`'] },
  json: { lineComments: [], blockComment: false, quotes: ['"'] },
  java: { lineComments: ['//'], blockComment: true, quotes: ["'", '"'] },
  c: { lineComments: ['//'], blockComment: true, quotes: ["'", '"'] },
  cpp: { lineComments: ['//'], blockComment: true, quotes: ["'", '"'] },
  go: { lineComments: ['//'], blockComment: true, quotes: ["'", '"', '`'] },
  rust: { lineComments: ['//'], blockComment: true, quotes: ["'", '"'] },
  swift: { lineComments: ['//'], blockComment: true, quotes: ['"'] },
  kotlin: { lineComments: ['//'], blockComment: true, quotes: ["'", '"'] },
  dart: { lineComments: ['//'], blockComment: true, quotes: ["'", '"'] },
  php: { lineComments: ['//', '#'], blockComment: true, quotes: ["'", '"'] },
  ruby: { lineComments: ['#'], blockComment: false, quotes: ["'", '"'] },
  css: { lineComments: [], blockComment: true, quotes: ["'", '"'] },
  scss: { lineComments: ['//'], blockComment: true, quotes: ["'", '"'] },
  sass: { lineComments: ['//'], blockComment: true, quotes: ["'", '"'] },
  bash: { lineComments: ['#'], blockComment: false, quotes: ["'", '"'], hashBoundary: true },
  sql: { lineComments: ['--'], blockComment: true, quotes: ["'", '"', '`'] }
};

const BASH_PAIRS = new Map<string, string[]>([
  ['if', ['fi']], ['for', ['done']], ['while', ['done']], ['until', ['done']], ['select', ['done']], ['case', ['esac']]
]);
const SQL_PAIRS = new Map<string, string[]>([
  ['begin', ['end']], ['case', ['end']]
]);
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

export function foldStrategy(language: string): FoldStrategy {
  if (language === 'python' || language === 'yaml') return 'indent';
  if (language === 'html' || language === 'xml') return 'markup';
  if (language === 'bash') return 'bash';
  if (language === 'sql') return 'sql';
  if (language === 'plaintext') return 'none';
  return 'brace';
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[char]!);
}

function detectLanguage(doc: MarkdownDocument, kind: DocumentKind): string {
  if (kind === 'json') return 'json';
  if (kind === 'yaml') return 'yaml';
  if (kind === 'xml') return 'xml';

  const ext = doc.name.split('.').pop()?.toLowerCase();
  const langMap: Record<string, string> = {
    'py': 'python', 'java': 'java', 'js': 'javascript', 'ts': 'typescript',
    'jsx': 'javascript', 'tsx': 'typescript', 'html': 'html', 'css': 'css',
    'scss': 'scss', 'sass': 'sass', 'sql': 'sql', 'sh': 'bash', 'bash': 'bash',
    'c': 'c', 'cpp': 'cpp', 'h': 'c', 'hpp': 'cpp', 'go': 'go', 'rs': 'rust',
    'php': 'php', 'rb': 'ruby', 'swift': 'swift', 'kt': 'kotlin', 'dart': 'dart',
    'vue': 'html'
  };

  return langMap[ext || ''] || 'plaintext';
}

/**
 * Blank out comments and string literals while keeping the original length and newlines,
 * so bracket/keyword scanning cannot be fooled by braces inside strings or comments.
 */
export function stripSyntax(source: string, config: SyntaxConfig): string {
  const out: string[] = [];
  const length = source.length;
  const blank = (char: string) => (char === '\n' ? '\n' : ' ');
  let i = 0;
  while (i < length) {
    const char = source[i];
    const marker = config.lineComments.find(candidate => source.startsWith(candidate, i));
    if (marker && (!config.hashBoundary || marker !== '#' || i === 0 || /[\s;|&(]/.test(source[i - 1]))) {
      while (i < length && source[i] !== '\n') { out.push(' '); i++; }
      continue;
    }
    if (config.blockComment && char === '/' && source[i + 1] === '*') {
      out.push(' ', ' '); i += 2;
      while (i < length && !(source[i] === '*' && source[i + 1] === '/')) { out.push(blank(source[i])); i++; }
      if (i < length) { out.push(' ', ' '); i += 2; }
      continue;
    }
    if (config.quotes.includes(char)) {
      const quote = char;
      out.push(' '); i++;
      while (i < length && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < length) { out.push(blank(source[i]), blank(source[i + 1])); i += 2; continue; }
        if (source[i] === '\n' && quote !== '`') break;
        out.push(blank(source[i])); i++;
      }
      if (i < length && source[i] === quote) { out.push(' '); i++; }
      continue;
    }
    out.push(char); i++;
  }
  return out.join('');
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

function lineAt(starts: number[], index: number): number {
  let low = 0, high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= index) low = mid; else high = mid - 1;
  }
  return low;
}

function mergeRanges(ranges: FoldRange[]): FoldRange[] {
  const best = new Map<number, number>();
  for (const range of ranges) {
    if (range.end > range.start) best.set(range.start, Math.max(best.get(range.start) ?? -1, range.end));
  }
  return [...best.entries()].map(([start, end]) => ({ start, end })).sort((a, b) => a.start - b.start);
}

function braceRanges(cleaned: string, parentheses = false): FoldRange[] {
  const stack: Array<{ char: string; line: number }> = [];
  const ranges: FoldRange[] = [];
  let line = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const char = cleaned[i];
    if (char === '\n') { line++; continue; }
    if (char === '{' || char === '[' || (parentheses && char === '(')) { stack.push({ char, line }); continue; }
    if (char === '}' || char === ']' || (parentheses && char === ')')) {
      const opener = char === '}' ? '{' : char === ']' ? '[' : '(';
      let match = -1;
      for (let k = stack.length - 1; k >= 0; k--) if (stack[k].char === opener) { match = k; break; }
      if (match < 0) continue;
      const open = stack[match];
      stack.length = match;
      if (line > open.line) ranges.push({ start: open.line, end: line });
    }
  }
  return ranges;
}

function keywordRanges(cleaned: string, pairs: Map<string, string[]>, caseInsensitive = false): FoldRange[] {
  const starts = lineStarts(cleaned);
  const stack: Array<{ closers: string[]; line: number }> = [];
  const ranges: FoldRange[] = [];
  const pattern = /\b[A-Za-z_][A-Za-z0-9_]*\b/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(cleaned))) {
    const word = caseInsensitive ? match[0].toLowerCase() : match[0];
    const line = lineAt(starts, match.index);
    const openers = pairs.get(word);
    if (openers) { stack.push({ closers: openers, line }); continue; }
    let closeAt = -1;
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k].closers.includes(word)) { closeAt = k; break; }
    if (closeAt < 0) continue;
    const open = stack[closeAt];
    stack.length = closeAt;
    if (line > open.line) ranges.push({ start: open.line, end: line });
  }
  return ranges;
}

function blankMatches(source: string, pattern: RegExp): string {
  return source.replace(pattern, match => match.replace(/[^\n]/g, ' '));
}

export function markupRanges(source: string): FoldRange[] {
  let cleaned = blankMatches(source, /<!--[\s\S]*?-->/g);
  cleaned = blankMatches(cleaned, /<!\[CDATA\[[\s\S]*?\]\]>/g);
  // Raw text inside <script>/<style> may contain `<` comparisons; keep only the wrapping tags foldable.
  cleaned = cleaned.replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/gi, (_all, open: string, _tag: string, body: string, close: string) => open + body.replace(/[^\n]/g, ' ') + close);
  const starts = lineStarts(cleaned);
  const stack: Array<{ tag: string; line: number }> = [];
  const ranges: FoldRange[] = [];
  const tagPattern = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagPattern.exec(cleaned))) {
    const closing = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrs = match[3] ?? '';
    const line = lineAt(starts, match.index);
    if (!closing) {
      if (attrs.trimEnd().endsWith('/') || VOID_TAGS.has(tag)) continue;
      stack.push({ tag, line });
      continue;
    }
    let openAt = -1;
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k].tag === tag) { openAt = k; break; }
    if (openAt < 0) continue;
    const open = stack[openAt];
    stack.length = openAt;
    if (line > open.line) ranges.push({ start: open.line, end: line });
  }
  return ranges;
}

interface IndentInfo {
  indent: number;
  blank: boolean;
  comment: boolean;
}

function leadingIndent(line: string): number {
  let width = 0;
  for (const char of line) {
    if (char === ' ') width++;
    else if (char === '\t') width += 4;
    else break;
  }
  return width;
}

function plainIndentInfo(lines: string[]): IndentInfo[] {
  return lines.map(line => {
    const trimmed = line.trim();
    return { indent: leadingIndent(line), blank: trimmed === '', comment: trimmed.startsWith('#') };
  });
}

/** Advance the Python triple-quote state across one line (ignoring comments and single-line strings). */
function scanPythonLine(line: string, active: string | null): string | null {
  let i = 0;
  const length = line.length;
  while (i < length) {
    if (active) {
      if (line.startsWith(active, i)) { active = null; i += 3; continue; }
      if (line[i] === '\\') { i += 2; continue; }
      i++;
      continue;
    }
    const char = line[i];
    if (char === '#') break;
    if (char === '"' || char === "'") {
      if (line.slice(i, i + 3) === char.repeat(3)) { active = char.repeat(3); i += 3; continue; }
      i++;
      while (i < length) {
        if (line[i] === '\\') { i += 2; continue; }
        if (line[i] === char) { i++; break; }
        i++;
      }
      continue;
    }
    i++;
  }
  return active;
}

function pythonIndentInfo(lines: string[]): IndentInfo[] {
  let active: string | null = null;
  let ownerIndent = 0;
  const result: IndentInfo[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    const indent = leadingIndent(line);
    if (active) {
      // Continuation of a triple-quoted string belongs to the line that opened it.
      result.push({ indent: ownerIndent + 1, blank: false, comment: false });
      active = scanPythonLine(line, active);
      continue;
    }
    const comment = trimmed.startsWith('#');
    result.push({ indent, blank: trimmed === '', comment });
    if (trimmed !== '' && !comment) {
      active = scanPythonLine(line, active);
      if (active) ownerIndent = indent;
    }
  }
  return result;
}

function indentRangesFromInfo(info: IndentInfo[]): FoldRange[] {
  const ranges: FoldRange[] = [];
  for (let i = 0; i < info.length; i++) {
    if (info[i].blank || info[i].comment) continue;
    let last = -1;
    for (let j = i + 1; j < info.length; j++) {
      const next = info[j];
      if (next.blank) continue;
      if (next.indent <= info[i].indent) break;
      last = j;
    }
    if (last > i) ranges.push({ start: i, end: last });
  }
  return ranges;
}

export function computeFoldRanges(source: string, language: string): FoldRange[] {
  const lines = source.split('\n');
  if (lines.length < 2) return [];
  const strategy = foldStrategy(language);
  if (strategy === 'none') return [];
  if (strategy === 'indent') {
    return mergeRanges(indentRangesFromInfo(language === 'python' ? pythonIndentInfo(lines) : plainIndentInfo(lines)));
  }
  if (strategy === 'markup') return mergeRanges(markupRanges(source));
  const config = SYNTAX[language] ?? SYNTAX.javascript;
  const cleaned = stripSyntax(source, config);
  const ranges = braceRanges(cleaned, strategy === 'sql');
  if (strategy === 'bash') ranges.push(...keywordRanges(cleaned, BASH_PAIRS));
  if (strategy === 'sql') ranges.push(...keywordRanges(cleaned, SQL_PAIRS, true));
  return mergeRanges(ranges);
}

/**
 * Split highlight.js HTML into per-line HTML, closing and reopening spans around newlines
 * so multi-line tokens (block comments, template strings) stay valid inside each line element.
 */
export function splitHighlightedLines(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let current = '';
  let last = 0;
  const pattern = /<span\b[^>]*>|<\/span>|\n/g;
  const flush = () => {
    for (let k = open.length - 1; k >= 0; k--) current += '</span>';
    lines.push(current);
    current = open.join('');
  };
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    current += html.slice(last, match.index);
    last = pattern.lastIndex;
    const token = match[0];
    if (token === '\n') flush();
    else if (token === '</span>') { open.pop(); current += token; }
    else { open.push(token); current += token; }
  }
  current += html.slice(last);
  lines.push(current);
  return lines;
}

export function mountCode(
  root: HTMLElement,
  doc: MarkdownDocument,
  kind: DocumentKind,
  settings: ReaderSettings
): () => void {
  const language = detectLanguage(doc, kind);
  const fontSize = settings.codeFontSize;
  const showLineNumbers = settings.showLineNumbers;
  const source = doc.content.replace(/\r\n?/g, '\n');
  const sourceLines = source.split('\n');
  const lineCount = sourceLines.length;

  let highlightedCode: string;
  try {
    highlightedCode = hljs.highlight(source, { language }).value;
  } catch {
    highlightedCode = escapeHtml(source);
  }

  const highlightedLines = splitHighlightedLines(highlightedCode).slice(0, lineCount);
  while (highlightedLines.length < lineCount) highlightedLines.push('');
  const linesHtml = highlightedLines.map((html, index) => `<div class="code-line" data-line="${index}">${html || '<br>'}</div>`).join('');

  const foldRanges = computeFoldRanges(source, language);
  const rangeByStart = new Map(foldRanges.map(range => [range.start, range]));
  const folded = new Set<number>();
  const placeholders = new Map<number, HTMLElement>();

  root.innerHTML = `
    <div class="code-controls">
      <button class="code-control-btn" data-code-action="font-decrease">A−</button>
      <span class="code-font-size">${fontSize}px</span>
      <button class="code-control-btn" data-code-action="font-increase">A＋</button>
      <div class="code-control-divider"></div>
      <button class="code-control-btn ${showLineNumbers ? 'active' : ''}" data-code-action="toggle-lines" title="行号">
        <svg viewBox="0 0 20 20"><line x1="4" y1="5" x2="6" y2="5"/><line x1="4" y1="10" x2="6" y2="10"/><line x1="4" y1="15" x2="6" y2="15"/><line x1="9" y1="5" x2="17" y2="5"/><line x1="9" y1="10" x2="17" y2="10"/><line x1="9" y1="15" x2="17" y2="15"/></svg>
      </button>
      <button class="code-control-btn" data-code-action="toggle-wrap" title="自动换行">
        <svg viewBox="0 0 20 20"><path d="M3 5h14M3 10h10a3 3 0 0 1 0 6H9"/><path d="M11 13l-2 3 2 3"/></svg>
      </button>
      <button class="code-control-btn" data-code-action="copy" title="复制">
        <svg viewBox="0 0 20 20"><rect x="6" y="6" width="11" height="11" rx="2"/><path d="M4 13V4a2 2 0 0 1 2-2h7"/></svg>
      </button>
    </div>
    <div class="code-content-wrapper ${showLineNumbers ? 'with-line-numbers' : ''}" style="--code-size: ${fontSize}px;">
      <div class="code-line-numbers"></div>
      <pre class="code-content"><code class="hljs language-${language}" style="padding:0">${linesHtml}</code></pre>
    </div>
    <div class="code-info">${language} · ${lineCount} 行</div>
  `;

  let currentFontSize = fontSize;
  let currentShowLines = showLineNumbers;

  const wrapper = root.querySelector('.code-content-wrapper') as HTMLElement;
  const gutter = root.querySelector('.code-line-numbers') as HTMLElement;
  const fontSizeDisplay = root.querySelector('.code-font-size') as HTMLElement;
  const lineElements = [...root.querySelectorAll<HTMLElement>('.code-line')];
  let rowElements: HTMLElement[] = [];

  function setLineHidden(element: HTMLElement | undefined, hide: boolean): void {
    if (!element) return;
    element.hidden = hide;
    // Keep hiding independent from any future author display rules on these classes.
    element.style.display = hide ? 'none' : '';
  }

  function foldLabel(start: number, range: FoldRange, expanded: boolean): string {
    return `${expanded ? '折叠' : '展开'}第 ${start + 1} 至 ${range.end + 1} 行`;
  }

  function renderGutter(): void {
    const hasFolds = foldRanges.length > 0;
    gutter.hidden = !currentShowLines && !hasFolds;
    gutter.innerHTML = sourceLines.map((_, index) => {
      const range = rangeByStart.get(index);
      const isFolded = folded.has(index);
      let toggle = '';
      if (range) {
        // A span (role=button) keeps the gutter row exactly one line tall; a native button's UA padding would shift rows.
        toggle = `<span role="button" tabindex="0" class="code-fold-toggle" data-fold-line="${index}" aria-expanded="${!isFolded}" aria-label="${foldLabel(index, range, !isFolded)}">${isFolded ? '▸' : '▾'}</span>`;
      } else if (hasFolds) {
        toggle = '<span class="code-fold-spacer" aria-hidden="true"></span>';
      }
      const number = currentShowLines ? `<span class="code-line-number">${index + 1}</span>` : '';
      // Zero-width filler keeps every row one line tall when numbers are hidden, so toggles stay aligned.
      const filler = currentShowLines ? '' : '&#8203;';
      return `<div class="code-gutter-row" data-fold-row="${index}">${toggle}${number}${filler}</div>`;
    }).join('');
    rowElements = [...gutter.querySelectorAll<HTMLElement>('.code-gutter-row')];
  }

  function applyFolds(): void {
    const hidden = new Uint8Array(lineCount);
    for (const start of folded) {
      const range = rangeByStart.get(start);
      if (!range) continue;
      for (let index = start + 1; index <= range.end && index < lineCount; index++) hidden[index] = 1;
    }
    lineElements.forEach((element, index) => setLineHidden(element, hidden[index] === 1));
    rowElements.forEach((element, index) => setLineHidden(element, hidden[index] === 1));
    for (const [start, range] of rangeByStart) {
      const isFolded = folded.has(start);
      const toggle = rowElements[start]?.querySelector<HTMLElement>('.code-fold-toggle');
      if (toggle) {
        toggle.textContent = isFolded ? '▸' : '▾';
        toggle.setAttribute('aria-expanded', String(!isFolded));
        toggle.setAttribute('aria-label', foldLabel(start, range, !isFolded));
      }
      const existing = placeholders.get(start);
      if (isFolded && !existing) {
        const marker = document.createElement('span');
        marker.setAttribute('role', 'button');
        marker.tabIndex = 0;
        marker.className = 'code-fold-placeholder';
        marker.dataset.foldLine = String(start);
        marker.setAttribute('aria-expanded', 'false');
        marker.setAttribute('aria-label', foldLabel(start, range, false));
        marker.textContent = `⋯ ${range.end - start} 行`;
        lineElements[start]?.append(marker);
        placeholders.set(start, marker);
      } else if (!isFolded && existing) {
        existing.remove();
        placeholders.delete(start);
      }
    }
  }

  function toggleFold(index: number): void {
    if (!rangeByStart.has(index)) return;
    if (folded.has(index)) folded.delete(index); else folded.add(index);
    applyFolds();
  }

  function activateFold(element: HTMLElement): void {
    const index = Number(element.dataset.foldLine);
    if (!Number.isInteger(index) || !rangeByStart.has(index)) return;
    const fromPlaceholder = element.classList.contains('code-fold-placeholder');
    toggleFold(index);
    if (fromPlaceholder) rowElements[index]?.querySelector<HTMLElement>('.code-fold-toggle')?.focus();
  }

  renderGutter();
  applyFolds();

  root.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target as HTMLElement;
    const foldTarget = target.closest<HTMLElement>('[data-fold-line]');
    if (!foldTarget) return;
    event.preventDefault();
    activateFold(foldTarget);
  });

  root.addEventListener('click', async event => {
    const target = event.target as HTMLElement;
    const foldTarget = target.closest<HTMLElement>('[data-fold-line]');
    if (foldTarget) {
      activateFold(foldTarget);
      return;
    }
    const button = target.closest('[data-code-action]') as HTMLButtonElement;
    if (!button) return;

    const action = button.dataset.codeAction;

    switch (action) {
      case 'font-decrease':
        currentFontSize = Math.max(10, currentFontSize - 1);
        wrapper.style.setProperty('--code-size', `${currentFontSize}px`);
        fontSizeDisplay.textContent = `${currentFontSize}px`;
        break;
      case 'font-increase':
        currentFontSize = Math.min(24, currentFontSize + 1);
        wrapper.style.setProperty('--code-size', `${currentFontSize}px`);
        fontSizeDisplay.textContent = `${currentFontSize}px`;
        break;
      case 'toggle-lines':
        currentShowLines = !currentShowLines;
        wrapper.classList.toggle('with-line-numbers', currentShowLines);
        button.classList.toggle('active', currentShowLines);
        renderGutter();
        applyFolds();
        break;
      case 'toggle-wrap':
        wrapper.classList.toggle('wrap-lines');
        button.classList.toggle('active', wrapper.classList.contains('wrap-lines'));
        break;
      case 'copy':
        try {
          await navigator.clipboard.writeText(doc.content);
          button.classList.add('copied');
          setTimeout(() => button.classList.remove('copied'), 2000);
        } catch (err) {
          console.error('复制失败', err);
        }
        break;
    }
  });

  return () => {
    // Listeners live on root and are released with it when the reader unmounts.
  };
}
