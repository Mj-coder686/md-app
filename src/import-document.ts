import DOMPurify from 'dompurify';
import type { DocumentKind } from './types';

export const MAX_FILE_BYTES = 80 * 1024 * 1024;

export function documentKind(name: string): DocumentKind {
  const lowerName = name.toLowerCase();

  // PDF
  if (/\.pdf$/i.test(lowerName)) return 'pdf';

  // Word
  if (/\.docx$/i.test(lowerName)) return 'word';
  if (/\.doc$/i.test(lowerName)) throw new Error('旧版 .doc 暂不支持，请先另存为 .docx 或 PDF 后打开。');

  // Markdown
  if (/\.(md|markdown|mdown|mkd)$/i.test(lowerName)) return 'md';

  // Text
  if (/\.txt$/i.test(lowerName)) return 'txt';

  // CSV/TSV
  if (/\.csv$/i.test(lowerName)) return 'csv';
  if (/\.tsv$/i.test(lowerName)) return 'tsv';

  // Excel
  if (/\.(xlsx|xls)$/i.test(lowerName)) return 'excel';

  // JSON
  if (/\.json$/i.test(lowerName)) return 'json';

  // YAML
  if (/\.(yml|yaml)$/i.test(lowerName)) return 'yaml';

  // XML
  if (/\.xml$/i.test(lowerName)) return 'xml';

  // Code files
  if (/\.(py|java|js|ts|jsx|tsx|html|css|scss|sass|sql|sh|bash|c|cpp|h|hpp|go|rs|php|rb|swift|kt|dart|vue)$/i.test(lowerName)) return 'code';

  throw new Error('不支持的文件格式。支持：MD、PDF、Word、TXT、CSV、Excel、JSON、YAML、XML 和常见代码文件。');
}

export async function readDocument(name: string, data: ArrayBuffer): Promise<{ kind: DocumentKind; content: string }> {
  if (data.byteLength > MAX_FILE_BYTES) throw new Error('文件超过 80 MB，请选择较小的文件。');
  const kind = documentKind(name);

  // Text-based formats
  if (kind === 'md' || kind === 'txt' || kind === 'json' || kind === 'yaml' || kind === 'xml' || kind === 'code') {
    return { kind, content: new TextDecoder().decode(data).replace(/^\uFEFF/, '') };
  }

  // CSV/TSV
  if (kind === 'csv' || kind === 'tsv') {
    return { kind, content: new TextDecoder().decode(data).replace(/^\uFEFF/, '') };
  }

  // Excel (placeholder for now)
  if (kind === 'excel') {
    return { kind, content: 'Excel 支持即将推出' };
  }

  // PDF
  if (kind === 'pdf') {
    if (!new TextDecoder().decode(data.slice(0, 1024)).includes('%PDF-')) throw new Error('这个文件不是有效的 PDF。');
    return { kind, content: '' };
  }

  // Word
  const mammoth = await import('mammoth/mammoth.browser');
  const result = await mammoth.convertToHtml({ arrayBuffer: data }, { externalFileAccess: false });
  const content = DOMPurify.sanitize(result.value, { FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form'] });
  const template = document.createElement('template');
  template.innerHTML = content;
  template.content.querySelectorAll('img').forEach(img => {
    if (!/^data:image\//i.test(img.getAttribute('src') ?? '')) { img.removeAttribute('src'); img.alt = '外部图片（离线不加载）'; }
  });
  return { kind, content: template.innerHTML };
}
