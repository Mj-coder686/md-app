import type { AppSettings, Theme } from '../types';
import { icons } from './icons';

function switchRow(key: string, title: string, caption: string, on: boolean): string {
  return `<div class="setting-row"><div class="setting-label"><strong>${title}</strong><small>${caption}</small></div><button type="button" class="switch ${on ? 'on' : ''}" data-toggle="${key}" role="switch" aria-checked="${on}" aria-label="${title}"><span></span></button></div>`;
}

function stepperRow(key: string, title: string, caption: string, display: string): string {
  return `<div class="setting-row"><div class="setting-label"><strong>${title}</strong><small>${caption}</small></div><div class="stepper"><button type="button" data-step="${key}:-1" aria-label="减小${title}">−</button><span data-step-value="${key}">${display}</span><button type="button" data-step="${key}:1" aria-label="增大${title}">+</button></div></div>`;
}

function segmentRow(key: string, title: string, caption: string, options: Array<{ value: string; label: string }>, current: string): string {
  return `<div class="setting-row"><div class="setting-label"><strong>${title}</strong><small>${caption}</small></div><div class="segment">${options.map(option => `<button type="button" data-segment="${key}:${option.value}" class="${option.value === current ? 'active' : ''}">${option.label}</button>`).join('')}</div></div>`;
}

function themeCard(value: Theme, label: string, caption: string, current: Theme): string {
  const active = value === current;
  return `<button type="button" class="theme-card ${active ? 'active' : ''}" data-theme-option="${value}" aria-pressed="${active}">
    <span class="theme-preview preview-${value}"><i class="tp-nav"></i><i class="tp-card"><b></b><b></b></i><i class="tp-card"><b></b><b></b></i></span>
    <span class="theme-name">${label}${active ? icons.check : ''}</span><small>${caption}</small>
  </button>`;
}

const accents = ['#007AFF', '#2563EB', '#7C3AED', '#10B981', '#F59E0B', '#F97066'];

export function settingsView(settings: AppSettings): string {
  return `<div class="app-shell settings-shell">
    <header class="sub-nav"><button type="button" class="icon-button" data-view="library" aria-label="返回">${icons.back}</button><h1>设置</h1><span class="nav-side"></span></header>
    <main>
      <h2 class="group-title">外观</h2>
      <section class="group">
        <div class="theme-grid">${themeCard('paper', '浅灰', 'iOS 默认', settings.theme)}${themeCard('light', '纯白', '明亮', settings.theme)}${themeCard('dark', '深色', '夜读', settings.theme)}</div>
        <div class="setting-row accent-row"><div class="setting-label"><strong>强调色</strong><small>按钮、链接与选中状态</small></div><div class="accent-swatches">
          <button type="button" class="accent-swatch reset ${settings.customAccent ? '' : 'active'}" data-accent="" aria-label="默认强调色">${settings.customAccent ? '' : icons.check}</button>
          ${accents.map(color => `<button type="button" class="accent-swatch ${settings.customAccent === color ? 'active' : ''}" data-accent="${color}" style="--swatch:${color}" aria-label="强调色 ${color}">${settings.customAccent === color ? icons.check : ''}</button>`).join('')}
        </div></div>
      </section>

      <h2 class="group-title">阅读排版</h2>
      <section class="group">
        ${stepperRow('fontSize', '正文字号', 'Markdown 与 Word 正文', `${settings.fontSize}`)}
        ${stepperRow('lineHeight', '行距', '正文行高倍数', settings.lineHeight.toFixed(1))}
        ${segmentRow('fontStyle', '字体风格', '简洁无衬线或书卷衬线', [{ value: 'sans', label: '简洁' }, { value: 'serif', label: '书卷' }], settings.fontStyle)}
        ${segmentRow('lineWidth', '页面宽度', '窄栏更专注，宽栏适合表格', [{ value: 'narrow', label: '窄栏' }, { value: 'wide', label: '宽栏' }], settings.lineWidth)}
      </section>

      <h2 class="group-title">表格（CSV）</h2>
      <section class="group">
        ${stepperRow('csv.fontSize', '表格字号', '单元格文字大小', `${settings.csv.fontSize}`)}
        ${switchRow('csv.zebra', '斑马纹', '隔行使用极浅色背景', settings.csv.zebra)}
        ${switchRow('csv.freezeHeader', '冻结首行', '滚动时固定表头', settings.csv.freezeHeader)}
        ${switchRow('csv.freezeFirstColumn', '冻结首列', '横向滚动时固定第一列', settings.csv.freezeFirstColumn)}
      </section>

      <h2 class="group-title">代码与文本</h2>
      <section class="group">
        ${stepperRow('code.fontSize', '代码字号', '代码、JSON、YAML 与 TXT', `${settings.code.fontSize}`)}
        ${switchRow('code.lineNumbers', '显示行号', '左侧等宽行号', settings.code.lineNumbers)}
        ${switchRow('code.wrap', '自动换行', '长行折行显示，关闭后可横向滚动', settings.code.wrap)}
      </section>

      <h2 class="group-title">关于轻阅</h2>
      <section class="group">
        <div class="about-row"><span class="about-icon">${icons.doc}</span><div class="setting-label"><strong>轻阅 1.7 · iOS 极简版</strong><small>支持 MD、TXT、CSV、XLSX、PDF、DOCX、JSON、YAML、XML 与常见代码格式。文件只保存在本机，可离线阅读；Excel 解析接口已预留；旧 .doc / .xls 请先另存为新格式。</small></div></div>
      </section>
      <p class="privacy-note">无需登录、没有网络同步、没有广告。</p>
    </main>
  </div>`;
}
