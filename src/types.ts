import type { MarkdownRule } from './markdown-rules';

export type Theme = 'paper' | 'light' | 'dark';
export type FontStyle = 'sans' | 'serif';
export type ViewMode = 'read' | 'edit';
export type EditorMode = 'live' | 'source';
export type DocumentCategory = 'md' | 'csv' | 'excel' | 'pdf' | 'word' | 'json' | 'yaml' | 'txt' | 'code';
export type DocumentType = 'text' | 'pdf' | 'docx' | 'xlsx';
export type LibraryCategory = 'all' | DocumentCategory;
export type SortMode = 'recent' | 'name' | 'size' | 'type';

export interface LibraryQuery {
  category: LibraryCategory;
  search: string;
  sort: SortMode;
}

export interface DocumentProgress {
  /** 0–1, drives the "已读 85%" label. */
  percent: number;
  scrollY?: number;
  scrollLeft?: number;
  page?: number;
  zoom?: number;
}

export interface DocumentMeta {
  id: string;
  name: string;
  ext: string;
  category: DocumentCategory;
  type: DocumentType;
  language?: string;
  sizeBytes: number;
  lineCount?: number;
  wordCount?: number;
  pageCount?: number;
  rowCount?: number;
  columnCount?: number;
  /** `documents:${id}` for text/HTML content, `files:${id}` for binary originals. */
  contentRef: string;
  fingerprint?: string;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
  progress: DocumentProgress;
}

export interface CsvSettings {
  fontSize: number;
  zebra: boolean;
  freezeHeader: boolean;
  freezeFirstColumn: boolean;
}

export interface CodeSettings {
  fontSize: number;
  lineNumbers: boolean;
  wrap: boolean;
}

export interface AppSettings {
  theme: Theme;
  customBackground: string | null;
  customAccent: string | null;
  fontStyle: FontStyle;
  fontSize: number;
  lineHeight: number;
  lineWidth: 'narrow' | 'wide';
  csv: CsvSettings;
  code: CodeSettings;
}

export interface StoredState {
  version: 2;
  documents: DocumentMeta[];
  currentId: string | null;
  settings: AppSettings;
  markdownRules: MarkdownRule[];
}
