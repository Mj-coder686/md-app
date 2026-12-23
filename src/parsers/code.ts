export interface OutlineEntry {
  id: string;
  title: string;
  level: number;
  line: number;
}

export interface FoldRange {
  startLine: number;
  endLine: number;
  depth: number;
}

export interface CodeModel {
  language: string;
  lineCount: number;
  outline: OutlineEntry[];
  folds: FoldRange[];
}

const indentLanguages = new Set(['python', 'yaml']);
const noFolding = new Set(['plaintext', 'csv', 'markdown']);

/** Brace/bracket folds for JSON and C-like languages, ignoring strings and comments. */
export function braceFolds(lines: string[]): FoldRange[] {
  const folds: FoldRange[] = [];
  const stack: Array<{ line: number; depth: number }> = [];
  let inBlockComment = false;
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    let inString = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const next = line[i + 1];
      if (inBlockComment) {
        if (ch === '*' && next === '/') { inBlockComment = false; i++; }
        continue;
      }
      if (inString) {
        if (ch === '\\') { i++; continue; }
        if (ch === inString) inString = '';
        continue;
      }
      if (ch === '/' && next === '/') break;
      if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { inString = ch; continue; }
      if (ch === '{' || ch === '[') stack.push({ line: n, depth: stack.length });
      else if (ch === '}' || ch === ']') {
        const open = stack.pop();
        if (open && n > open.line) folds.push({ startLine: open.line + 1, endLine: n + 1, depth: open.depth });
      }
    }
  }
  return folds;
}

/** Indentation folds for Python/YAML. A parent owns the deeper lines below it. */
export function indentFolds(lines: string[]): FoldRange[] {
  const folds: FoldRange[] = [];
  const stack: Array<{ indent: number; line: number; hasChild: boolean; depth: number }> = [];
  const close = (indent: number, endLine: number): void => {
    while (stack.length && indent <= stack[stack.length - 1].indent) {
      const open = stack.pop()!;
      if (open.hasChild && endLine > open.line + 1) folds.push({ startLine: open.line + 1, endLine, depth: open.depth });
    }
  };
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!line.trim()) continue;
    const indent = /^\s*/.exec(line)![0].length;
    close(indent, n);
    if (stack.length && indent > stack[stack.length - 1].indent) stack[stack.length - 1].hasChild = true;
    stack.push({ indent, line: n, hasChild: false, depth: stack.length });
  }
  close(-1, lines.length);
  return folds;
}

/** Matching-tag folds for XML/HTML. */
export function tagFolds(lines: string[]): FoldRange[] {
  const folds: FoldRange[] = [];
  const stack: Array<{ tag: string; line: number; depth: number }> = [];
  const pattern = /<\/?([A-Za-z_][\w:.-]*)(?:\s[^<>]*)?>/g;
  for (let n = 0; n < lines.length; n++) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(lines[n]))) {
      const whole = match[0];
      const tag = match[1];
      if (whole.startsWith('</')) {
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].tag !== tag) continue;
          const open = stack[i];
          stack.length = i;
          if (n > open.line) folds.push({ startLine: open.line + 1, endLine: n + 1, depth: open.depth });
          break;
        }
      } else if (!whole.endsWith('/>') && !whole.startsWith('<?') && !whole.startsWith('<!')) {
        stack.push({ tag, line: n, depth: stack.length });
      }
    }
  }
  return folds;
}

const patterns: Record<string, RegExp[]> = {
  javascript: [
    /^(\s*)(?:export\s+)?(?:async\s+)?function\s+([\w$]+)/,
    /^(\s*)(?:export\s+)?class\s+([\w$]+)/,
    /^(\s*)(?:export\s+)?(?:interface|type|enum)\s+([\w$]+)/,
    /^(\s*)(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>/
  ],
  python: [/^(\s*)(?:async\s+)?def\s+(\w+)/, /^(\s*)class\s+(\w+)/],
  java: [/^(\s*)(?:public|private|protected)?\s*(?:static\s+)?(?:final\s+)?class\s+(\w+)/, /^(\s*)(?:public|private|protected)\s+[\w<>\[\]]+\s+(\w+)\s*\(/],
  css: [/^([^{}\s][^{}]*?)\s*\{\s*$/],
  sql: [/^\s*CREATE\s+(?:TABLE|VIEW|INDEX|TRIGGER)\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w."`]+)/i],
  bash: [/^(\s*)(?:function\s+)?([\w.-]+)\s*\(\)\s*\{?/]
};
patterns.typescript = patterns.javascript;
patterns.c = [/^(\s*)(?:[\w*]+\s+)+(\w+)\s*\([^;]*$/];
patterns.cpp = patterns.c;
patterns.go = [/^(\s*)func\s+(?:\([^)]*\)\s*)?(\w+)/, /^(\s*)type\s+(\w+)\s+(?:struct|interface)/];
patterns.rust = [/^(\s*)(?:pub\s+)?(?:fn|struct|enum|trait|impl)\s+(\w+)/];
patterns.ruby = [/^(\s*)(?:def|class|module)\s+(\w+)/];
patterns.php = [/^(\s*)(?:public|private|protected)?\s*(?:static\s+)?function\s+(\w+)/, /^(\s*)class\s+(\w+)/];
patterns.kotlin = [/^(\s*)(?:fun|class|object)\s+(\w+)/];
patterns.swift = [/^(\s*)(?:func|class|struct|enum)\s+(\w+)/];
patterns.csharp = [/^(\s*)(?:public|private|protected|internal)?\s*(?:static\s+)?(?:class|struct|interface|enum)\s+(\w+)/];

export function codeOutline(lines: string[], language: string): OutlineEntry[] {
  const rules = patterns[language] ?? [];
  const outline: OutlineEntry[] = [];
  lines.forEach((line, index) => {
    if (outline.length >= 200 || !line.trim()) return;
    for (const rule of rules) {
      const match = rule.exec(line);
      if (!match) continue;
      const isSelector = language === 'css';
      const indent = isSelector ? '' : match[1] ?? '';
      const title = (isSelector ? match[1] : match[2] ?? match[1] ?? '').trim();
      if (!title) continue;
      outline.push({ id: `line-${index + 1}`, title, level: indent.length > 0 ? 2 : 1, line: index + 1 });
      break;
    }
  });
  return outline;
}

export function analyzeCode(text: string, language: string): CodeModel {
  const lines = text.split('\n');
  let folds: FoldRange[] = [];
  if (language === 'xml') folds = tagFolds(lines);
  else if (indentLanguages.has(language)) folds = indentFolds(lines);
  else if (!noFolding.has(language)) folds = braceFolds(lines);
  return { language, lineCount: lines.length, outline: codeOutline(lines, language), folds };
}
