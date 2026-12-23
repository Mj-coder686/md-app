import type { MarkdownDocument, DocumentKind, ReaderSettings } from './types';

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const nextChar = line[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[char]!);
}

export function mountCsv(
  root: HTMLElement,
  doc: MarkdownDocument,
  kind: DocumentKind,
  settings: ReaderSettings
): () => void {
  const delimiter = kind === 'tsv' ? '\t' : ',';
  const lines = kind === 'excel' ? [] : doc.content.split(/\r?\n/).filter(line => line.trim());
  const rows = lines.map(line => parseCsvLine(line, delimiter));

  const maxCols = rows.length ? Math.max(...rows.map(row => row.length)) : 0;
  const headers = rows[0] || [];
  const dataRows = rows.slice(1);

  const fontSize = settings.csvFontSize;
  const showZebra = settings.csvZebraStripes;
  const freezeHeader = settings.csvFreezeHeader;

  root.innerHTML = `
    <div class="csv-controls">
      <button class="csv-control-btn" data-csv-action="font-decrease">A−</button>
      <span class="csv-font-size">${fontSize}px</span>
      <button class="csv-control-btn" data-csv-action="font-increase">A＋</button>
      <div class="csv-control-divider"></div>
      <button class="csv-control-btn ${showZebra ? 'active' : ''}" data-csv-action="toggle-zebra" title="斑马纹">
        <svg viewBox="0 0 20 20"><rect x="2" y="3" width="16" height="3"/><rect x="2" y="9" width="16" height="3"/><rect x="2" y="15" width="16" height="3"/></svg>
      </button>
      <button class="csv-control-btn ${freezeHeader ? 'active' : ''}" data-csv-action="toggle-freeze" title="冻结表头">
        <svg viewBox="0 0 20 20"><rect x="2" y="2" width="16" height="16" rx="1"/><line x1="2" y1="7" x2="18" y2="7"/><line x1="8" y1="7" x2="8" y2="18"/></svg>
      </button>
    </div>
    <div class="csv-table-wrapper ${freezeHeader ? 'freeze-header' : ''} ${showZebra ? 'zebra' : ''}" style="--csv-size: ${fontSize}px;">
      ${kind === 'excel' ? '<p class="csv-excel-placeholder">Excel（.xlsx）阅读功能即将推出，当前为预留入口。</p>' : `
      <table class="csv-table">
        <thead>
          <tr>
            <th class="csv-index-header">#</th>
            ${Array.from({ length: maxCols }, (_, i) => `<th>${escapeHtml(headers[i] || `列 ${i + 1}`)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${dataRows.map((row, rowIndex) => `
            <tr>
              <td class="csv-index">${rowIndex + 1}</td>
              ${Array.from({ length: maxCols }, (_, i) => {
                const cell = row[i] || '';
                const isNumber = /^-?\d+\.?\d*$/.test(cell.trim());
                return `<td class="${isNumber ? 'csv-number' : ''}">${escapeHtml(cell)}</td>`;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>`}
    </div>
    <div class="csv-info">${kind === 'excel' ? 'Excel · 即将支持' : `${dataRows.length} 行 × ${maxCols} 列`}</div>
  `;

  let currentFontSize = fontSize;
  let currentZebra = showZebra;
  let currentFreeze = freezeHeader;

  const wrapper = root.querySelector('.csv-table-wrapper') as HTMLElement;
  const fontSizeDisplay = root.querySelector('.csv-font-size') as HTMLElement;

  root.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    const button = target.closest('[data-csv-action]') as HTMLButtonElement;
    if (!button) return;

    const action = button.dataset.csvAction;

    switch (action) {
      case 'font-decrease':
        currentFontSize = Math.max(10, currentFontSize - 1);
        wrapper.style.setProperty('--csv-size', `${currentFontSize}px`);
        fontSizeDisplay.textContent = `${currentFontSize}px`;
        break;
      case 'font-increase':
        currentFontSize = Math.min(24, currentFontSize + 1);
        wrapper.style.setProperty('--csv-size', `${currentFontSize}px`);
        fontSizeDisplay.textContent = `${currentFontSize}px`;
        break;
      case 'toggle-zebra':
        currentZebra = !currentZebra;
        wrapper.classList.toggle('zebra', currentZebra);
        button.classList.toggle('active', currentZebra);
        break;
      case 'toggle-freeze':
        currentFreeze = !currentFreeze;
        wrapper.classList.toggle('freeze-header', currentFreeze);
        button.classList.toggle('active', currentFreeze);
        break;
    }
  });

  return () => {
    // Cleanup if needed
  };
}