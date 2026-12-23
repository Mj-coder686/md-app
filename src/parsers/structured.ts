import { isMap, isSeq, parseDocument } from 'yaml';
import { analyzeCode, braceFolds, indentFolds, tagFolds, type CodeModel, type OutlineEntry } from './code';

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

function lineAt(starts: number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return low + 1;
}

export function analyzeJson(text: string): CodeModel {
  const lines = text.split('\n');
  const folds = braceFolds(lines);
  const outline: OutlineEntry[] = [];
  try {
    const value: unknown = JSON.parse(text);
    const starts = lineStarts(text);
    let searchFrom = 0;
    const locate = (key: string): number => {
      const needle = `"${key.replace(/(["\\])/g, '\\$1')}"`;
      const index = text.indexOf(needle, searchFrom);
      if (index < 0) return 1;
      searchFrom = index + needle.length;
      return lineAt(starts, index);
    };
    const visit = (node: unknown, key: string, depth: number): void => {
      if (outline.length >= 120 || depth > 3) return;
      if (Array.isArray(node)) {
        const line = locate(key);
        outline.push({ id: `line-${line}`, title: `${key} · ${node.length} 项`, level: depth, line });
        node.slice(0, 20).forEach((item, index) => {
          if (item && typeof item === 'object') visit(item, String(index), depth + 1);
        });
        return;
      }
      if (!node || typeof node !== 'object') return;
      if (key) {
        const line = locate(key);
        outline.push({ id: `line-${line}`, title: key, level: depth, line });
      }
      for (const [childKey, child] of Object.entries(node)) {
        if (outline.length >= 120) return;
        if (child !== null && typeof child === 'object') {
          visit(child, childKey, key ? depth + 1 : depth);
        } else {
          const line = locate(childKey);
          outline.push({ id: `line-${line}`, title: childKey, level: key ? depth + 1 : depth, line });
        }
      }
    };
    visit(value, '', 1);
  } catch { /* Invalid JSON keeps brace folds and plain text display. */ }
  return { language: 'json', lineCount: lines.length, outline, folds };
}

export function analyzeYaml(text: string): CodeModel {
  const lines = text.split('\n');
  const folds = indentFolds(lines);
  const outline: OutlineEntry[] = [];
  try {
    const starts = lineStarts(text);
    const doc = parseDocument(text);
    const visit = (node: unknown, depth: number): void => {
      if (outline.length >= 120 || depth > 3 || !node) return;
      if (isMap(node)) {
        for (const item of node.items) {
          const key = item.key as { value?: unknown; range?: [number, number, number] | null } | null;
          const title = String(key?.value ?? '?');
          const offset = key?.range?.[0] ?? 0;
          const line = lineAt(starts, offset);
          outline.push({ id: `line-${line}`, title, level: depth, line });
          if (isMap(item.value) || isSeq(item.value)) visit(item.value, depth + 1);
        }
      } else if (isSeq(node)) {
        node.items.slice(0, 20).forEach(item => {
          if (isMap(item) || isSeq(item)) visit(item, depth + 1);
        });
      }
    };
    if (doc.contents) visit(doc.contents, 1);
  } catch { /* Fall through to the indentation outline below. */ }
  if (!outline.length) {
    lines.forEach((line, index) => {
      const match = /^(\s*)(?:-\s*)?([\w一-鿿"'.@#$-]+):(?:\s|$)/.exec(line);
      if (match && outline.length < 120) {
        outline.push({ id: `line-${index + 1}`, title: match[2].replace(/^["']|["']$/g, ''), level: Math.min(3, 1 + Math.floor(match[1].length / 2)), line: index + 1 });
      }
    });
  }
  return { language: 'yaml', lineCount: lines.length, outline, folds };
}

export function analyzeXml(text: string): CodeModel {
  const lines = text.split('\n');
  const folds = tagFolds(lines);
  const outline: OutlineEntry[] = [];
  const stack: string[] = [];
  const pattern = /<\/?([A-Za-z_][\w:.-]*)(?:\s[^<>]*)?>/g;
  lines.forEach((line, n) => {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(line))) {
      const whole = match[0];
      const tag = match[1];
      if (whole.startsWith('</')) {
        const index = stack.lastIndexOf(tag);
        if (index >= 0) stack.length = index;
      } else if (!whole.endsWith('/>') && !whole.startsWith('<?') && !whole.startsWith('<!')) {
        if (stack.length < 2 && outline.length < 100) {
          outline.push({ id: `line-${n + 1}`, title: `<${tag}>`, level: stack.length + 1, line: n + 1 });
        }
        stack.push(tag);
      }
    }
  });
  return { language: 'xml', lineCount: lines.length, outline, folds };
}

export function analyzeStructured(text: string, language: string): CodeModel {
  if (language === 'json') return analyzeJson(text);
  if (language === 'yaml') return analyzeYaml(text);
  if (language === 'xml') return analyzeXml(text);
  return analyzeCode(text, language);
}
