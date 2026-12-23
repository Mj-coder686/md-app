import { AppError } from './errors';
import type { DocumentCategory, DocumentType, LibraryCategory } from './types';

export interface FormatInfo {
  ext: string;
  category: DocumentCategory;
  type: DocumentType;
  language?: string;
  /** Main badge text, e.g. MD / CSV / XLS / PDF / W / JSON / YAML / TXT / 代码. */
  badge: string;
  /** Optional glyph drawn above the badge text, e.g. # / { } / </>. */
  glyph?: string;
}

const mdExtensions = ['md', 'markdown', 'mdown', 'mkd'];
const codeLanguages: Array<[string, string]> = [
  ['xml', 'xml'], ['html', 'xml'], ['htm', 'xml'],
  ['css', 'css'],
  ['js', 'javascript'], ['jsx', 'javascript'], ['mjs', 'javascript'], ['cjs', 'javascript'],
  ['ts', 'typescript'], ['tsx', 'typescript'],
  ['py', 'python'], ['java', 'java'], ['sql', 'sql'],
  ['sh', 'bash'], ['bash', 'bash'],
  ['c', 'c'], ['h', 'c'], ['cpp', 'cpp'], ['cc', 'cpp'], ['hpp', 'cpp'],
  ['go', 'go'], ['rs', 'rust'], ['rb', 'ruby'], ['php', 'php'],
  ['kt', 'kotlin'], ['swift', 'swift'], ['cs', 'csharp']
];

const rules: FormatInfo[] = [
  ...mdExtensions.map(ext => ({ ext, category: 'md' as const, type: 'text' as const, language: 'markdown', badge: 'MD', glyph: '#' })),
  { ext: 'txt', category: 'txt', type: 'text', language: 'plaintext', badge: 'TXT' },
  { ext: 'csv', category: 'csv', type: 'text', language: 'csv', badge: 'CSV' },
  { ext: 'tsv', category: 'csv', type: 'text', language: 'csv', badge: 'CSV' },
  { ext: 'xlsx', category: 'excel', type: 'xlsx', badge: 'XLS' },
  { ext: 'pdf', category: 'pdf', type: 'pdf', badge: 'PDF' },
  { ext: 'docx', category: 'word', type: 'docx', badge: 'W' },
  { ext: 'json', category: 'json', type: 'text', language: 'json', badge: 'JSON', glyph: '{ }' },
  { ext: 'yaml', category: 'yaml', type: 'text', language: 'yaml', badge: 'YAML', glyph: '{ }' },
  { ext: 'yml', category: 'yaml', type: 'text', language: 'yaml', badge: 'YAML', glyph: '{ }' },
  ...codeLanguages.map(([ext, language]) => ({ ext, category: 'code' as const, type: 'text' as const, language, badge: '代码', glyph: '</>' }))
];

const byExtension = new Map(rules.map(rule => [rule.ext, rule]));

export const ACCEPT_EXTENSIONS: string[] = [...byExtension.keys()];
// Legacy formats stay selectable so the user gets an explicit explanation.
export const ACCEPT_ATTRIBUTE = [...ACCEPT_EXTENSIONS, 'doc', 'xls'].map(ext => `.${ext}`).join(',');

export function extensionOf(name: string): string {
  const match = /\.([^.\\/]+)$/.exec(name.trim());
  return match ? match[1].toLowerCase() : '';
}

export function classifyFile(name: string): FormatInfo {
  const ext = extensionOf(name);
  if (ext === 'doc') throw new AppError('E_LEGACY_DOC', '旧版 .doc 暂不支持，请先另存为 .docx 或 PDF 后打开。');
  if (ext === 'xls') throw new AppError('E_LEGACY_DOC', '旧版 .xls 暂不支持，请先另存为 .xlsx 或 CSV 后打开。');
  const rule = byExtension.get(ext);
  if (!rule) throw new AppError('E_UNSUPPORTED_FORMAT', '暂不支持这种格式。可打开 MD、TXT、CSV、XLSX、PDF、DOCX、JSON、YAML 或常见代码文件。');
  return rule;
}

/** Never throws; used when rebuilding metadata for existing local documents. */
export function safeClassify(name: string): FormatInfo | undefined {
  try { return classifyFile(name); } catch { return undefined; }
}

export const CATEGORY_LABELS: Record<LibraryCategory, string> = {
  all: '全部', md: 'MD', csv: 'CSV', excel: 'Excel', pdf: 'PDF', word: 'Word',
  json: 'JSON', yaml: 'YAML', txt: 'TXT', code: '代码'
};

export const CATEGORY_ORDER: LibraryCategory[] = ['all', 'md', 'csv', 'excel', 'pdf', 'word', 'json', 'yaml', 'txt', 'code'];

export function formatSize(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
