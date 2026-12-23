import { CATEGORY_ORDER } from './formats';
import type { DocumentMeta, LibraryCategory, LibraryQuery } from './types';

export type { LibraryQuery } from './types';

export interface LibraryResult {
  items: DocumentMeta[];
  counts: Record<LibraryCategory, number>;
  total: number;
}

function emptyCounts(): Record<LibraryCategory, number> {
  return Object.fromEntries(CATEGORY_ORDER.map(category => [category, 0])) as Record<LibraryCategory, number>;
}

export function queryDocuments(docs: DocumentMeta[], query: LibraryQuery): LibraryResult {
  const counts = emptyCounts();
  for (const doc of docs) {
    counts.all++;
    if (doc.category in counts) counts[doc.category]++;
  }
  const term = query.search.trim().toLocaleLowerCase();
  const items = docs.filter(doc =>
    (query.category === 'all' || doc.category === query.category) &&
    (!term || doc.name.toLocaleLowerCase().includes(term))
  );
  const byName = (a: DocumentMeta, b: DocumentMeta) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
  items.sort((a, b) => {
    switch (query.sort) {
      case 'name': return byName(a, b);
      case 'size': return b.sizeBytes - a.sizeBytes || byName(a, b);
      case 'type': return a.category.localeCompare(b.category) || byName(a, b);
      default: return b.lastOpenedAt.localeCompare(a.lastOpenedAt) || byName(a, b);
    }
  });
  return { items, counts, total: items.length };
}
