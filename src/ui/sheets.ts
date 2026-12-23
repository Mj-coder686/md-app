import { icons } from './icons';

export function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]!);
}

export function showToast(message: string): void {
  let toast = document.querySelector<HTMLDivElement>('#toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.className = 'toast';
    document.body.append(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  window.setTimeout(() => toast?.classList.remove('show'), 2400);
}

export interface SheetHandle {
  root: HTMLElement;
  close: () => void;
}

const sheetStack: Array<() => void> = [];

/** Closes the most recently opened sheet; used by the Android back gesture. */
export function closeTopSheet(): boolean {
  const close = sheetStack[sheetStack.length - 1];
  if (!close) return false;
  close();
  return true;
}

/** Bottom sheet host shared by action sheets, prompts, details and drawers. */
export function openSheet(content: string, options: { className?: string; onClose?: () => void } = {}): SheetHandle {
  const host = document.createElement('div');
  host.className = 'sheet-host';
  host.innerHTML = `<div class="sheet-backdrop" data-sheet-close></div><section class="sheet ${options.className ?? ''}" role="dialog" aria-modal="true">${content}</section>`;
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    const index = sheetStack.indexOf(close);
    if (index >= 0) sheetStack.splice(index, 1);
    host.remove();
    options.onClose?.();
  };
  const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  host.addEventListener('click', event => {
    if ((event.target as HTMLElement).closest('[data-sheet-close]')) close();
  });
  document.body.append(host);
  sheetStack.push(close);
  return { root: host, close };
}

export interface SheetAction {
  id: string;
  label: string;
  icon?: string;
  destructive?: boolean;
}

export function openActionSheet(options: { title?: string; subtitle?: string; actions: SheetAction[]; onSelect: (id: string) => void }): SheetHandle {
  const content = `
    ${options.title ? `<header class="sheet-head"><h2>${escapeHtml(options.title)}</h2>${options.subtitle ? `<p>${escapeHtml(options.subtitle)}</p>` : ''}</header>` : ''}
    <div class="sheet-actions">
      ${options.actions.map(action => `<button type="button" class="sheet-action ${action.destructive ? 'destructive' : ''}" data-sheet-action="${action.id}">${action.icon ? `<span class="sheet-action-icon">${action.icon}</span>` : ''}<span>${escapeHtml(action.label)}</span></button>`).join('')}
    </div>
    <button type="button" class="sheet-cancel" data-sheet-close>取消</button>`;
  const handle = openSheet(content, { className: 'sheet-actions-host' });
  handle.root.querySelectorAll<HTMLButtonElement>('[data-sheet-action]').forEach(button => {
    button.addEventListener('click', () => {
      const id = button.dataset.sheetAction!;
      handle.close();
      options.onSelect(id);
    });
  });
  return handle;
}

export function openConfirmSheet(options: { title: string; message: string; confirmLabel: string; destructive?: boolean; onConfirm: () => void }): SheetHandle {
  const content = `
    <header class="sheet-head"><h2>${escapeHtml(options.title)}</h2><p>${escapeHtml(options.message)}</p></header>
    <div class="sheet-actions">
      <button type="button" class="sheet-action ${options.destructive ? 'destructive' : ''}" data-confirm><span class="sheet-action-icon">${options.destructive ? icons.trash : icons.check}</span><span>${escapeHtml(options.confirmLabel)}</span></button>
    </div>
    <button type="button" class="sheet-cancel" data-sheet-close>取消</button>`;
  const handle = openSheet(content);
  handle.root.querySelector('[data-confirm]')!.addEventListener('click', () => {
    handle.close();
    options.onConfirm();
  });
  return handle;
}

export function openPromptSheet(options: { title: string; value?: string; placeholder?: string; confirmLabel?: string; onSubmit: (value: string) => void }): SheetHandle {
  const content = `
    <header class="sheet-head"><h2>${escapeHtml(options.title)}</h2></header>
    <div class="sheet-body"><input class="sheet-input" value="${escapeHtml(options.value ?? '')}" placeholder="${escapeHtml(options.placeholder ?? '')}" autocomplete="off"></div>
    <div class="sheet-actions"><button type="button" class="sheet-action" data-confirm><span class="sheet-action-icon">${icons.check}</span><span>${escapeHtml(options.confirmLabel ?? '保存')}</span></button></div>
    <button type="button" class="sheet-cancel" data-sheet-close>取消</button>`;
  const handle = openSheet(content);
  const input = handle.root.querySelector<HTMLInputElement>('.sheet-input')!;
  const submit = (): void => {
    const value = input.value.trim();
    if (!value) { input.focus(); return; }
    handle.close();
    options.onSubmit(value);
  };
  handle.root.querySelector('[data-confirm]')!.addEventListener('click', submit);
  input.addEventListener('keydown', event => { if (event.key === 'Enter') submit(); });
  window.setTimeout(() => { input.focus(); input.select(); }, 60);
  return handle;
}
