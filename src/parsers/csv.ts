export interface CsvTable {
  delimiter: string;
  headers: string[];
  rows: string[][];
  /** Parsed data rows (excluding the header). */
  totalRows: number;
  totalCols: number;
  truncated: boolean;
  truncatedRows?: boolean;
  truncatedCols?: boolean;
}

export interface CsvInspect {
  delimiter: string;
  totalRows: number;
  totalCols: number;
}

export interface CsvParseOptions {
  delimiter?: string;
  maxRows?: number;
  maxCols?: number;
}

export const CSV_PREVIEW_MAX_ROWS = 20000;
export const CSV_PREVIEW_MAX_COLS = 300;

/** Picks the delimiter with the most consistent per-line count in a small sample. */
export function detectDelimiter(text: string): string {
  const sample = text.slice(0, 8192);
  let best = ',';
  let bestScore = -1;
  for (const candidate of ['\t', ',', ';']) {
    const counts: number[] = [];
    let inQuotes = false;
    let count = 0;
    for (let i = 0; i < sample.length && counts.length < 12; i++) {
      const ch = sample[i];
      if (ch === '"') {
        if (inQuotes && sample[i + 1] === '"') i++;
        else inQuotes = !inQuotes;
      } else if (!inQuotes) {
        if (ch === candidate) count++;
        else if (ch === '\n' || ch === '\r') {
          if (count > 0) counts.push(count);
          count = 0;
        }
      }
    }
    if (count > 0) counts.push(count);
    if (!counts.length) continue;
    const consistent = counts.every(value => value === counts[0]);
    const score = Math.min(...counts) * (consistent ? 3 : 1) + counts.length * 0.01;
    if (score > bestScore) { bestScore = score; best = candidate; }
  }
  return best;
}

/** Streams rows with quote/CRLF handling; no intermediate full-document array. */
export function* scanCsvRows(text: string, delimiter: string): Generator<string[]> {
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === '') { inQuotes = true; continue; }
    if (ch === delimiter) { row.push(field); field = ''; continue; }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      const current = row;
      row = [];
      if (current.length === 1 && current[0] === '') continue;
      yield current;
      continue;
    }
    field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    yield row;
  }
}

export function inspectCsv(text: string): CsvInspect {
  const delimiter = detectDelimiter(text);
  let totalRows = 0;
  let totalCols = 0;
  for (const row of scanCsvRows(text, delimiter)) {
    totalRows++;
    totalCols = Math.max(totalCols, row.length);
  }
  // The first row is treated as the header everywhere else.
  return { delimiter, totalRows: Math.max(0, totalRows - 1), totalCols };
}

export function parseCsv(text: string, options: CsvParseOptions = {}): CsvTable {
  const delimiter = options.delimiter ?? detectDelimiter(text);
  const maxRows = options.maxRows ?? CSV_PREVIEW_MAX_ROWS;
  const maxCols = options.maxCols ?? CSV_PREVIEW_MAX_COLS;
  const headers: string[] = [];
  const rows: string[][] = [];
  let totalCols = 0;
  let truncated = false;
  let tableTruncatedRows = false;
  let tableTruncatedCols = false;
  for (const row of scanCsvRows(text, delimiter)) {
    const target = headers.length || rows.length ? rows : headers;
    if (target === rows && rows.length >= maxRows) { truncated = true; tableTruncatedRows = true; break; }
    const cells = row.length > maxCols ? row.slice(0, maxCols) : row;
    if (row.length > maxCols) { truncated = true; tableTruncatedCols = true; }
    totalCols = Math.max(totalCols, cells.length);
    if (target === headers) headers.push(...cells);
    else rows.push(cells);
  }
  return { delimiter, headers, rows, totalRows: rows.length, totalCols, truncated, truncatedRows: tableTruncatedRows, truncatedCols: tableTruncatedCols };
}

/** Same parser, but yields to the event loop every chunk so big files stay responsive. */
export async function parseCsvAsync(text: string, options: CsvParseOptions & { chunkSize?: number } = {}): Promise<CsvTable> {
  const delimiter = options.delimiter ?? detectDelimiter(text);
  const maxRows = options.maxRows ?? CSV_PREVIEW_MAX_ROWS;
  const maxCols = options.maxCols ?? CSV_PREVIEW_MAX_COLS;
  const chunkSize = options.chunkSize ?? 500;
  const table: CsvTable = { delimiter, headers: [], rows: [], totalRows: 0, totalCols: 0, truncated: false, truncatedRows: false, truncatedCols: false };
  let count = 0;
  for (const row of scanCsvRows(text, delimiter)) {
    const cells = row.length > maxCols ? row.slice(0, maxCols) : row;
    if (row.length > maxCols) { table.truncated = true; table.truncatedCols = true; }
    table.totalCols = Math.max(table.totalCols, cells.length);
    if (!table.headers.length) table.headers.push(...cells);
    else {
      if (table.rows.length >= maxRows) { table.truncated = true; table.truncatedRows = true; break; }
      table.rows.push(cells);
    }
    if (++count % chunkSize === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  table.totalRows = table.rows.length;
  return table;
}
