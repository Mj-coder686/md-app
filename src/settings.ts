import type { AppSettings } from './types';

export const defaultSettings: AppSettings = {
  theme: 'paper',
  customBackground: null,
  customAccent: null,
  fontStyle: 'sans',
  fontSize: 17,
  lineHeight: 1.9,
  lineWidth: 'narrow',
  csv: { fontSize: 14, zebra: true, freezeHeader: true, freezeFirstColumn: false },
  code: { fontSize: 13, lineNumbers: true, wrap: false }
};

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, number));
}

export function normalizeSettings(raw: unknown): AppSettings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<AppSettings>;
  const csv: Partial<AppSettings['csv']> = input.csv ?? {};
  const code: Partial<AppSettings['code']> = input.code ?? {};
  return {
    theme: input.theme === 'light' || input.theme === 'dark' ? input.theme : 'paper',
    customBackground: typeof input.customBackground === 'string' ? input.customBackground : null,
    customAccent: typeof input.customAccent === 'string' ? input.customAccent : null,
    fontStyle: input.fontStyle === 'serif' ? 'serif' : 'sans',
    fontSize: clamp(input.fontSize, 14, 24, defaultSettings.fontSize),
    lineHeight: Math.round(clamp(input.lineHeight, 1.4, 2.4, defaultSettings.lineHeight) * 100) / 100,
    lineWidth: input.lineWidth === 'wide' ? 'wide' : 'narrow',
    csv: {
      fontSize: clamp(csv.fontSize, 11, 20, defaultSettings.csv.fontSize),
      zebra: csv.zebra !== false,
      freezeHeader: csv.freezeHeader !== false,
      freezeFirstColumn: csv.freezeFirstColumn === true
    },
    code: {
      fontSize: clamp(code.fontSize, 11, 20, defaultSettings.code.fontSize),
      lineNumbers: code.lineNumbers !== false,
      wrap: code.wrap === true
    }
  };
}

export function applyAppearance(settings: AppSettings): void {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.font = settings.fontStyle;
  root.dataset.width = settings.lineWidth;
  root.style.setProperty('--reader-size', `${settings.fontSize}px`);
  root.style.setProperty('--reader-leading', String(settings.lineHeight));
  root.style.setProperty('--csv-size', `${settings.csv.fontSize}px`);
  root.style.setProperty('--code-size', `${settings.code.fontSize}px`);
  if (settings.customAccent) root.style.setProperty('--accent-custom', settings.customAccent);
  else root.style.removeProperty('--accent-custom');
  if (settings.customBackground) root.style.setProperty('--bg-custom', settings.customBackground);
  else root.style.removeProperty('--bg-custom');
  const themeColor = settings.customBackground || (settings.theme === 'dark' ? '#000000' : settings.theme === 'light' ? '#FFFFFF' : '#F2F2F7');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor);
}
