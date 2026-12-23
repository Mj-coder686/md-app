import DOMPurify from 'dompurify';
import { AppError } from './errors';
import { classifyFile, type FormatInfo } from './formats';
import { inspectCsv } from './parsers/csv';
import { plainTextFromMarkdown } from './markdown';

export const MAX_FILE_BYTES = 80 * 1024 * 1024;

export interface ImportStats {
  lineCount?: number;
  wordCount?: number;
  rowCount?: number;
  columnCount?: number;
}

export interface ImportPayload {
  format: FormatInfo;
  content?: string;
  binary?: ArrayBuffer;
  stats: ImportStats;
}

/** UTF-8 (with BOM) first, then GBK so Chinese CSV/TXT files stay readable. */
export function decodeText(data: ArrayBuffer): { text: string; encoding: 'utf-8' | 'gbk' } {
  const bytes = new Uint8Array(data);
  if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-8' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' };
  } catch {
    try {
      return { text: new TextDecoder('gbk').decode(bytes), encoding: 'gbk' };
    } catch {
      throw new AppError('E_ENCODING', '无法识别文件编码，请另存为 UTF-8 后重试。');
    }
  }
}

export async function readDocument(name: string, data: ArrayBuffer): Promise<ImportPayload> {
  if (data.byteLength > MAX_FILE_BYTES) throw new AppError('E_FILE_TOO_LARGE', '文件超过 80 MB，请选择较小的文件。');
  const format = classifyFile(name);
  if (format.type === 'pdf') {
    if (!new TextDecoder().decode(data.slice(0, 1024)).includes('%PDF-')) throw new AppError('E_INVALID_PDF', '这个文件不是有效的 PDF。');
    return { format, binary: data, stats: {} };
  }
  if (format.type === 'xlsx') {
    const head = new Uint8Array(data.slice(0, 4));
    if (head[0] !== 0x50 || head[1] !== 0x4B) throw new AppError('E_CORRUPT_FILE', '这个文件不是有效的 Excel（.xlsx）文件。');
    return { format, binary: data, stats: {} };
  }
  if (format.type === 'docx') {
    const mammoth = await import('mammoth/mammoth.browser');
    let html: string;
    try {
      const result = await mammoth.convertToHtml({ arrayBuffer: data }, { externalFileAccess: false });
      html = DOMPurify.sanitize(result.value, { FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form'] });
    } catch {
      throw new AppError('E_CORRUPT_FILE', '这份 Word 文档无法解析，可能已损坏或不是有效的 .docx。');
    }
    const template = document.createElement('template');
    template.innerHTML = html;
    template.content.querySelectorAll('img').forEach(img => {
      if (!/^data:image\//i.test(img.getAttribute('src') ?? '')) {
        img.removeAttribute('src');
        img.alt = '外部图片（离线不加载）';
      }
    });
    const content = template.innerHTML;
    return { format, content, binary: data, stats: { wordCount: (template.content.textContent ?? '').replace(/\s+/g, '').length } };
  }
  const { text } = decodeText(data);
  const content = text.replace(/^﻿/, '');
  const stats: ImportStats = { lineCount: content.split('\n').length };
  if (format.category === 'csv') {
    const info = inspectCsv(content);
    stats.rowCount = info.totalRows;
    stats.columnCount = info.totalCols;
  } else if (format.category === 'md' || format.category === 'txt') {
    stats.wordCount = plainTextFromMarkdown(content).length;
  }
  return { format, content, stats };
}
