import { cloneDefaultMarkdownRules, normalizeMarkdownRules } from './markdown-rules';
import { normalizeSettings } from './settings';
import { extensionOf, safeClassify } from './formats';
import type { DocumentCategory, DocumentMeta, DocumentProgress, DocumentType, StoredState } from './types';

const STATE_KEY = 'md-reader-state-v2';
const LEGACY_STATE_KEY = 'md-reader-state-v1';
const DOCS_DB = 'md-reader-documents';
const STORE = 'documents';
const FILES = 'files';

interface LegacyDocument {
  id?: string;
  name?: string;
  content?: string;
  createdAt?: string;
  updatedAt?: string;
  kind?: 'md' | 'pdf' | 'word';
  scrollY?: number;
  page?: number;
  pageCount?: number;
  zoom?: number;
  fingerprint?: string;
}

let queue: Promise<void> = Promise.resolve();

function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.catch(() => {}).then(operation);
  queue = result.then(() => undefined, () => undefined);
  return result;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DOCS_DB, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' });
      if (!request.result.objectStoreNames.contains(FILES)) {
        const files = request.result.createObjectStore(FILES, { keyPath: 'id' });
        const cursor = request.transaction!.objectStore(STORE).openCursor();
        cursor.onsuccess = () => {
          const item = cursor.result;
          if (!item) return;
          if (item.value.data) {
            files.put({ id: item.value.id, data: item.value.data });
            const doc = { ...item.value };
            delete doc.data;
            item.update(doc);
          }
          item.continue();
        };
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readStore<T>(store: string, action: (objectStore: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const request = action(db.transaction(store, 'readonly').objectStore(store));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).finally(() => db.close());
}

function writeStores(stores: string[], action: (transaction: IDBTransaction) => void): Promise<void> {
  return enqueue(async () => {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(stores, 'readwrite');
        action(transaction);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error('本机存储不可用'));
      });
    } finally { db.close(); }
  });
}

function textBytes(content: string): number {
  return new Blob([content]).size;
}

function progressOf(raw: Partial<DocumentProgress> | undefined, legacy?: LegacyDocument): DocumentProgress {
  return {
    percent: Math.min(1, Math.max(0, raw?.percent ?? 0)),
    scrollY: raw?.scrollY ?? legacy?.scrollY,
    scrollLeft: raw?.scrollLeft,
    page: raw?.page ?? legacy?.page,
    zoom: raw?.zoom ?? legacy?.zoom
  };
}

function fallbackCategory(legacy: LegacyDocument): { category: DocumentCategory; type: DocumentType } {
  if (legacy.kind === 'pdf') return { category: 'pdf', type: 'pdf' };
  if (legacy.kind === 'word') return { category: 'word', type: 'docx' };
  return { category: 'md', type: 'text' };
}

function metaFromLegacy(raw: LegacyDocument, content?: string): DocumentMeta {
  const name = raw.name || '未命名.md';
  const format = safeClassify(name);
  const fallback = fallbackCategory(raw);
  const category = format?.category ?? fallback.category;
  const type = format?.type ?? fallback.type;
  const now = new Date().toISOString();
  const updatedAt = raw.updatedAt ?? raw.createdAt ?? now;
  const id = raw.id || crypto.randomUUID();
  const body = content ?? raw.content;
  return {
    id,
    name,
    ext: extensionOf(name) || (type === 'pdf' ? 'pdf' : type === 'docx' ? 'docx' : 'md'),
    category,
    type,
    language: format?.language,
    sizeBytes: body != null ? textBytes(body) : 0,
    lineCount: body != null && type === 'text' ? body.split('\n').length : undefined,
    pageCount: raw.pageCount,
    contentRef: `${type === 'text' ? STORE : FILES}:${id}`,
    fingerprint: raw.fingerprint,
    createdAt: raw.createdAt ?? updatedAt,
    updatedAt,
    lastOpenedAt: updatedAt,
    progress: progressOf(undefined, raw)
  };
}

function normalizeMeta(raw: Partial<DocumentMeta> & { id?: string; name?: string }): DocumentMeta | undefined {
  if (!raw || typeof raw.id !== 'string' || !raw.id) return undefined;
  const name = typeof raw.name === 'string' && raw.name ? raw.name : '未命名.md';
  const format = safeClassify(name);
  const type: DocumentType = raw.type === 'pdf' || raw.type === 'docx' || raw.type === 'xlsx' ? raw.type : 'text';
  const now = new Date().toISOString();
  return {
    id: raw.id,
    name,
    ext: raw.ext || extensionOf(name) || format?.ext || 'md',
    category: raw.category ?? format?.category ?? 'md',
    type,
    language: raw.language ?? format?.language,
    sizeBytes: Number.isFinite(raw.sizeBytes) ? Number(raw.sizeBytes) : 0,
    lineCount: raw.lineCount,
    wordCount: raw.wordCount,
    pageCount: raw.pageCount,
    rowCount: raw.rowCount,
    columnCount: raw.columnCount,
    contentRef: raw.contentRef || `${type === 'text' ? STORE : FILES}:${raw.id}`,
    fingerprint: raw.fingerprint,
    createdAt: raw.createdAt ?? now,
    updatedAt: raw.updatedAt ?? raw.createdAt ?? now,
    lastOpenedAt: raw.lastOpenedAt ?? raw.updatedAt ?? raw.createdAt ?? now,
    progress: progressOf(raw.progress)
  };
}

function emptyState(): StoredState {
  return { version: 2, documents: [], currentId: null, settings: normalizeSettings(undefined), markdownRules: cloneDefaultMarkdownRules() };
}

export function saveMetadata(state: StoredState): void {
  localStorage.setItem(STATE_KEY, JSON.stringify({
    version: 2,
    documents: state.documents,
    currentId: state.currentId,
    settings: state.settings,
    markdownRules: state.markdownRules
  }));
}

async function migrateLegacy(raw: unknown): Promise<StoredState | undefined> {
  if (!raw || typeof raw !== 'object') return undefined;
  const legacy = raw as { documents?: LegacyDocument[]; currentId?: string | null; settings?: unknown; markdownRules?: unknown };
  const records = await readStore<Array<LegacyDocument & { id: string }>>(STORE, store => store.getAll());
  const byId = new Map(records.map(record => [record.id, record]));
  const documents: DocumentMeta[] = [];
  const seen = new Set<string>();
  for (const legacyDoc of Array.isArray(legacy.documents) ? legacy.documents : []) {
    if (!legacyDoc?.id || seen.has(legacyDoc.id)) continue;
    seen.add(legacyDoc.id);
    documents.push(metaFromLegacy(legacyDoc, byId.get(legacyDoc.id)?.content));
  }
  for (const record of records) {
    if (seen.has(record.id)) continue;
    documents.push(metaFromLegacy(record, record.content));
  }
  return {
    version: 2,
    documents,
    currentId: legacy.currentId ?? null,
    settings: normalizeSettings(legacy.settings),
    markdownRules: normalizeMarkdownRules(legacy.markdownRules)
  };
}

async function recoverOrphans(state: StoredState): Promise<void> {
  try {
    const keys = await readStore<IDBValidKey[]>(STORE, store => store.getAllKeys());
    const known = new Set(state.documents.map(doc => doc.id));
    for (const key of keys) {
      const id = String(key);
      if (known.has(id)) continue;
      const record = await readStore<LegacyDocument & { id: string }>(STORE, store => store.get(id));
      if (record) state.documents.push(metaFromLegacy(record, record.content));
    }
  } catch { /* Recovery is best effort; normal documents are unaffected. */ }
}

export async function loadState(): Promise<StoredState> {
  let state: StoredState | undefined;
  try {
    const rawV2 = localStorage.getItem(STATE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<StoredState>;
      state = {
        version: 2,
        documents: (Array.isArray(parsed.documents) ? parsed.documents : []).map(doc => normalizeMeta(doc)).filter((doc): doc is DocumentMeta => Boolean(doc)),
        currentId: parsed.currentId ?? null,
        settings: normalizeSettings(parsed.settings),
        markdownRules: normalizeMarkdownRules(parsed.markdownRules)
      };
    }
  } catch { state = undefined; }
  if (!state) {
    try {
      const legacyRaw = localStorage.getItem(LEGACY_STATE_KEY);
      if (legacyRaw) {
        state = await migrateLegacy(JSON.parse(legacyRaw));
        // Write the new snapshot immediately; the v1 key stays as a backup.
        if (state) saveMetadata(state);
      }
    } catch { state = undefined; }
  }
  if (!state) state = emptyState();
  await recoverOrphans(state);
  if (state.currentId && !state.documents.some(doc => doc.id === state.currentId)) state.currentId = null;
  return state;
}

export function saveDocumentContent(id: string, content: string): Promise<void> {
  return writeStores([STORE], transaction => { transaction.objectStore(STORE).put({ id, content }); });
}

export function saveDocumentBinary(id: string, data: ArrayBuffer): Promise<void> {
  return writeStores([FILES], transaction => { transaction.objectStore(FILES).put({ id, data }); });
}

export function deleteDocumentData(id: string): Promise<void> {
  return writeStores([STORE, FILES], transaction => {
    transaction.objectStore(STORE).delete(id);
    transaction.objectStore(FILES).delete(id);
  });
}

export async function loadDocumentContent(id: string): Promise<string | undefined> {
  const record = await readStore<{ content?: string } | undefined>(STORE, store => store.get(id));
  return record?.content;
}

export async function loadDocumentBinary(id: string): Promise<ArrayBuffer | undefined> {
  const record = await readStore<{ data?: ArrayBuffer } | undefined>(FILES, store => store.get(id));
  return record?.data;
}
