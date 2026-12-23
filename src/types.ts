export type Theme = 'paper' | 'light' | 'dark' | 'ocean' | 'forest' | 'sunset' | 'lavender' | 'midnight';
export type FontStyle = 'sans' | 'serif';
export type ViewMode = 'read' | 'edit';
export type EditorMode = 'live' | 'source';
export type DocumentKind = 'md' | 'pdf' | 'word' | 'csv' | 'tsv' | 'excel' | 'txt' | 'json' | 'yaml' | 'xml' | 'code' | 'epub';
export type SortMode = 'time' | 'name' | 'format';
export type ViewLayout = 'grid' | 'list';

export interface MarkdownDocument {
  id: string;
  name: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  kind?: DocumentKind;
  data?: ArrayBuffer;
  scrollY?: number;
  page?: number;
  pageCount?: number;
  zoom?: number;
  fingerprint?: string;
}

export interface ReaderSettings {
  theme: Theme;
  fontStyle: FontStyle;
  fontSize: number;
  lineWidth: 'narrow' | 'wide';
  lineHeight: 'compact' | 'normal' | 'relaxed';
  codeFontSize: number;
  csvFontSize: number;
  showLineNumbers: boolean;
  csvZebraStripes: boolean;
  csvFreezeHeader: boolean;
  customBackground?: string;
  customAccent?: string;
}

export interface StoredState {
  documents: MarkdownDocument[];
  currentId: string | null;
  settings: ReaderSettings;
  markdownRules: import('./markdown-rules').MarkdownRule[];
}
