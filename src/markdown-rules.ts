export type MarkdownRuleStyle =
  | 'heading'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'quote'
  | 'inline-code'
  | 'code-block'
  | 'link'
  | 'list';

export interface MarkdownRule {
  id: string;
  name: string;
  pattern: string;
  style: MarkdownRuleStyle;
}

export interface MarkdownRuleCompile {
  rule: MarkdownRule;
  regex: RegExp;
  patternError?: string;
}

export const markdownStyleOptions: ReadonlyArray<{ value: MarkdownRuleStyle; label: string }> = [
  { value: 'heading', label: '标题（按 # 数量分级）' },
  { value: 'bold', label: '加粗' },
  { value: 'italic', label: '斜体' },
  { value: 'strike', label: '删除线' },
  { value: 'quote', label: '引用块' },
  { value: 'inline-code', label: '行内代码' },
  { value: 'code-block', label: '围栏代码块' },
  { value: 'link', label: '链接' },
  { value: 'list', label: '列表' }
];

export const defaultMarkdownRules: readonly MarkdownRule[] = [
  {
    id: 'heading',
    name: '标题',
    pattern: '^(?<mark>#{1,6})(?<space>[ \\t]+)(?<content>.*)$',
    style: 'heading'
  },
  {
    id: 'bold',
    name: '加粗',
    pattern: '(?<mark>\\*\\*|__)(?<content>.+?)\\1',
    style: 'bold'
  },
  {
    id: 'italic',
    name: '斜体',
    pattern: '(?<!\\*)(?<mark>\\*)(?!\\*)(?<content>[^*\\n]+?)(?<!\\*)\\*(?!\\*)',
    style: 'italic'
  },
  {
    id: 'strike',
    name: '删除线',
    pattern: '(?<mark>~~)(?<content>.+?)~~',
    style: 'strike'
  },
  {
    id: 'quote',
    name: '引用块',
    pattern: '^(?<mark>[ \\t]{0,3}>[ \\t]?)(?<content>.*)$',
    style: 'quote'
  },
  {
    id: 'inline-code',
    name: '行内代码',
    pattern: '(?<mark>`+)(?<content>[^`\\n]+?)\\1',
    style: 'inline-code'
  },
  {
    id: 'code-block',
    name: '围栏代码块',
    pattern: '^(?<mark>`{3,}|~{3,})(?<content>.*)$',
    style: 'code-block'
  },
  {
    id: 'link',
    name: '链接',
    pattern: '(?<mark>\\[)(?<content>[^\\]\\n]+)(?<tail>\\]\\([^)\\n]*\\))',
    style: 'link'
  },
  {
    id: 'list',
    name: '列表',
    pattern: '^(?<mark>[ \\t]{0,3}(?:[-*+]|\\d+[.)])[ \\t]+)(?<content>.*)$',
    style: 'list'
  }
];

const validStyles = new Set<MarkdownRuleStyle>(markdownStyleOptions.map(option => option.value));
let supportsIndices = true;
try {
  new RegExp('(?<probe>.)', 'd');
} catch {
  supportsIndices = false;
}

/** Compiles a JS regular expression for the editor's line-by-line matcher. */
export function compileMarkdownPattern(pattern: string): RegExp {
  return new RegExp(pattern, supportsIndices ? 'gd' : 'g');
}

export function compileMarkdownRules(rules: readonly MarkdownRule[]): MarkdownRuleCompile[] {
  return rules.map(rule => {
    try {
      return { rule, regex: compileMarkdownPattern(rule.pattern) };
    } catch (error) {
      return { rule, regex: /$a/gu, patternError: (error as Error).message };
    }
  });
}

export function markdownRuleError(rule: Pick<MarkdownRule, 'pattern'>): string | undefined {
  if (!rule.pattern.trim()) return '正则表达式不能为空。';
  try {
    compileMarkdownPattern(rule.pattern);
    return undefined;
  } catch (error) {
    return `正则表达式无效：${(error as Error).message}`;
  }
}

export function cloneDefaultMarkdownRules(): MarkdownRule[] {
  return defaultMarkdownRules.map(rule => ({ ...rule }));
}

export function newMarkdownRule(): MarkdownRule {
  return {
    id: `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: '自定义规则',
    pattern: '(?<content>.+)',
    style: 'bold'
  };
}

/** Sanitizes persisted rules. Missing data falls back to the built-in list. */
export function normalizeMarkdownRules(value: unknown): MarkdownRule[] {
  if (!Array.isArray(value)) return cloneDefaultMarkdownRules();
  const ids = new Set<string>();
  const rules: MarkdownRule[] = [];
  value.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const candidate = item as Partial<MarkdownRule>;
    if (typeof candidate.pattern !== 'string' || !candidate.pattern.trim()) return;
    if (!candidate.style || !validStyles.has(candidate.style)) return;
    if (markdownRuleError({ pattern: candidate.pattern })) return;
    let id = typeof candidate.id === 'string' && candidate.id ? candidate.id : `rule-${index + 1}`;
    while (ids.has(id)) id = `${id}-${index + 1}`;
    ids.add(id);
    rules.push({
      id,
      name: typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name.trim().slice(0, 80) : `规则 ${index + 1}`,
      pattern: candidate.pattern,
      style: candidate.style
    });
  });
  return rules;
}
