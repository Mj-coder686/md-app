import { EditorState, StateEffect, type Range, type Text } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  keymap,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import type { EditorMode } from './types';
import {
  compileMarkdownRules,
  type MarkdownRule,
  type MarkdownRuleCompile,
  type MarkdownRuleStyle
} from './markdown-rules';

const refreshEffect = StateEffect.define<null>();
const codeBlockStyles = new Set<MarkdownRuleStyle>(['code-block']);

export interface MarkdownEditorOptions {
  value: string;
  rules: readonly MarkdownRule[];
  mode: EditorMode;
  onChange: (length: number) => void;
}

export interface MarkdownEditorHandle {
  readonly composing: boolean;
  getValue(): string;
  setMode(mode: EditorMode): void;
  setRules(rules: readonly MarkdownRule[]): void;
  focus(): void;
  destroy(): void;
}

interface ContentRange {
  contentStart: number;
  contentEnd: number;
  complete: boolean;
}

type IndexedMatch = RegExpExecArray & {
  indices?: { groups?: Record<string, [number, number] | undefined> };
};

function codeFenceMatches(text: string, rules: readonly MarkdownRuleCompile[]): boolean {
  for (const { regex } of rules) {
    regex.lastIndex = 0;
    const match = regex.exec(text);
    if (match && match[0].length > 0) return true;
  }
  return false;
}

interface CodeLineState {
  /** 0 = outside, 1 = inside, 2 = on a fence line. */
  flags: Uint8Array;
  /** insideAt[number] is the fence state before line `number`. */
  insideAt: Uint8Array;
}

/**
 * Marks each line as outside (0), inside (1), or on a fence (2) of a fenced
 * code block. Only the fence rules are inspected, and only one lightweight
 * regular expression pass is needed per line.
 */
function scanCodeLines(doc: Text, rules: readonly MarkdownRuleCompile[]): CodeLineState {
  const codeRules = rules.filter(rule => codeBlockStyles.has(rule.rule.style));
  const flags = new Uint8Array(doc.lines + 1);
  const insideAt = new Uint8Array(doc.lines + 2);
  if (!codeRules.length) return { flags, insideAt };
  let inside = false;
  for (let number = 1; number <= doc.lines; number++) {
    insideAt[number] = inside ? 1 : 0;
    const fence = codeFenceMatches(doc.line(number).text, codeRules);
    if (fence) {
      flags[number] = 2;
      inside = !inside;
    } else if (inside) {
      flags[number] = 1;
    }
    insideAt[number + 1] = inside ? 1 : 0;
  }
  return { flags, insideAt };
}

function contentRange(match: RegExpExecArray): ContentRange | undefined {
  if (!match.groups || !Object.prototype.hasOwnProperty.call(match.groups, 'content')) return undefined;
  const value = match.groups.content;
  if (value === undefined) return { contentStart: 0, contentEnd: 0, complete: false };
  const indexed = match as IndexedMatch;
  const exact = indexed.indices?.groups?.content;
  if (exact) {
    // RegExp#indices are relative to the input line, while our caller adds
    // them to the start of the match.
    return { contentStart: exact[0] - match.index, contentEnd: exact[1] - match.index, complete: true };
  }
  const whole = match[0];
  if (!value) return { contentStart: whole.length, contentEnd: whole.length, complete: true };
  const fromEnd = whole.endsWith(value) ? whole.length - value.length : -1;
  const found = fromEnd >= 0 ? fromEnd : whole.indexOf(value);
  if (found < 0) return { contentStart: 0, contentEnd: whole.length, complete: false };
  return { contentStart: found, contentEnd: found + value.length, complete: true };
}

function headingLevel(match: RegExpExecArray): number {
  const mark = match.groups?.mark ?? '';
  const count = (mark.match(/#/g) ?? []).length;
  return Math.min(6, Math.max(1, count || 1));
}

function selectedLines(state: EditorState): Set<number> {
  const lines = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let number = first; number <= last; number++) lines.add(number);
  }
  return lines;
}

function linesKey(lines: Set<number>): string {
  return [...lines].sort((a, b) => a - b).join(',');
}

interface PreviewControl {
  mode: EditorMode;
  compiledRules: readonly MarkdownRuleCompile[];
}

class PreviewPlugin {
  decorations: DecorationSet;
  private rules: readonly MarkdownRuleCompile[];
  private mode: EditorMode;
  private activeKey: string;
  private codeLines: Uint8Array;
  private codeInsideAt: Uint8Array;
  private codeRules: readonly MarkdownRuleCompile[];
  private lastDoc: Text;
  private readonly control: PreviewControl;

  constructor(private readonly view: EditorView, control: PreviewControl) {
    this.control = control;
    this.mode = control.mode;
    this.rules = control.compiledRules;
    this.activeKey = linesKey(selectedLines(view.state));
    this.codeRules = this.rules.filter(rule => codeBlockStyles.has(rule.rule.style));
    const codeState = scanCodeLines(view.state.doc, this.rules);
    this.codeLines = codeState.flags;
    this.codeInsideAt = codeState.insideAt;
    this.lastDoc = view.state.doc;
    this.decorations = this.build();
  }

  update(update: ViewUpdate): void {
    // Do not replace DOM decorations while the IME is composing. CodeMirror
    // owns the composition; rebuilding it here can cancel Chinese input.
    if (update.view.composing) return;

    const forced = update.transactions.some(transaction =>
      transaction.effects.some(effect => effect.is(refreshEffect))
    );
    const modeChanged = this.control.mode !== this.mode;
    const rulesChanged = this.control.compiledRules !== this.rules;
    const docChanged = update.docChanged || update.state.doc !== this.lastDoc;
    const activeKey = linesKey(selectedLines(update.state));
    const activeChanged = activeKey !== this.activeKey;
    const viewportChanged = update.viewportChanged;

    if (forced || modeChanged || rulesChanged || docChanged || activeChanged || viewportChanged) {
      this.mode = this.control.mode;
      this.rules = this.control.compiledRules;
      this.activeKey = activeKey;
      this.lastDoc = update.state.doc;
      if (rulesChanged) {
        this.codeRules = this.rules.filter(rule => codeBlockStyles.has(rule.rule.style));
        this.replaceCodeState(update.state.doc);
      } else if (docChanged) {
        if (update.docChanged && update.startState.doc.lines === update.state.doc.lines) {
          this.updateCodeState(update);
        } else {
          this.replaceCodeState(update.state.doc);
        }
      }
      this.decorations = this.build();
    }
  }

  private replaceCodeState(doc: Text): void {
    const codeState = scanCodeLines(doc, this.rules);
    this.codeLines = codeState.flags;
    this.codeInsideAt = codeState.insideAt;
  }

  /**
   * Normal typing keeps the line count unchanged. Re-scan from the first
   * edited line only until the fence parity agrees with the cached state
   * again; lines below that point (including their decorations) are reused.
   * Enter, paste and other line-count changes fall back to a full scan.
   */
  private updateCodeState(update: ViewUpdate): void {
    const oldDoc = update.startState.doc;
    const newDoc = update.state.doc;
    if (oldDoc.lines !== newDoc.lines) {
      this.replaceCodeState(newDoc);
      return;
    }
    let first = oldDoc.lines + 1;
    let last = 0;
    update.changes.iterChangedRanges((fromA, toA) => {
      const startLine = oldDoc.lineAt(fromA).number;
      const endLine = oldDoc.lineAt(Math.max(fromA, toA - 1)).number;
      first = Math.min(first, startLine);
      last = Math.max(last, endLine);
    });
    if (!last) {
      this.replaceCodeState(newDoc);
      return;
    }
    const flags = this.codeLines;
    const insideAt = this.codeInsideAt;
    let inside = insideAt[first] !== 0;
    for (let number = first; number <= newDoc.lines; number++) {
      const previousParity = insideAt[number + 1] !== 0;
      const fence = codeFenceMatches(newDoc.line(number).text, this.codeRules);
      insideAt[number] = inside ? 1 : 0;
      flags[number] = fence ? 2 : inside ? 1 : 0;
      if (fence) inside = !inside;
      insideAt[number + 1] = inside ? 1 : 0;
      if (number >= last && inside === previousParity) break;
    }
  }

  private build(): DecorationSet {
    const { view } = this;
    const doc = view.state.doc;
    const ranges: Range<Decoration>[] = [];
    const visible = new Set<number>();
    const visibleRanges = view.visibleRanges.length ? view.visibleRanges : [view.viewport];
    for (const range of visibleRanges) {
      const first = doc.lineAt(range.from).number;
      const last = doc.lineAt(Math.max(range.from, range.to - 1)).number;
      for (let number = first; number <= last; number++) visible.add(number);
    }
    // One adjacent line on each side keeps line backgrounds and marker
    // visibility correct when CodeMirror scrolls by a fraction of a line.
    for (const number of [...visible]) {
      if (number > 1) visible.add(number - 1);
      if (number < doc.lines) visible.add(number + 1);
    }
    const active = selectedLines(view.state);

    for (const number of [...visible].sort((a, b) => a - b)) {
      const line = doc.line(number);
      const isCode = this.codeLines[number] !== 0;
      const isFence = this.codeLines[number] === 2;
      const isActive = active.has(number);
      const lineClasses: string[] = [];
      let handledHeading = false;
      let handledQuote = false;

      if (isCode) lineClasses.push(isFence ? 'cm-md-code-fence' : 'cm-md-code-line');

      for (const compiled of this.rules) {
        const { rule, regex } = compiled;
        if (isCode && rule.style !== 'code-block') continue;
        if (!isCode && rule.style === 'code-block') continue;
        regex.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(line.text))) {
          if (match[0].length === 0) {
            regex.lastIndex++;
            if (regex.lastIndex > line.text.length) break;
            continue;
          }
          const matchFrom = line.from + match.index;
          const matchTo = matchFrom + match[0].length;
          const content = contentRange(match);
          const hasContent = content?.complete === true;
          const contentFrom = hasContent ? matchFrom + content.contentStart : matchFrom;
          const contentTo = hasContent ? matchFrom + content.contentEnd : matchTo;

          if (rule.style === 'heading' && !handledHeading) {
            lineClasses.push('cm-md-heading', `cm-md-h${headingLevel(match)}`);
            handledHeading = true;
          } else if (rule.style === 'quote' && !handledQuote) {
            lineClasses.push('cm-md-quote');
            handledQuote = true;
          }

          if (!hasContent) {
            ranges.push(Decoration.mark({ class: this.contentClass(rule.style) }).range(matchFrom, matchTo));
            continue;
          }

          if (contentFrom > matchFrom) this.addMarker(ranges, matchFrom, contentFrom, rule.style, isActive);
          if (contentTo > contentFrom) {
            const className = this.contentClass(rule.style);
            if (className) ranges.push(Decoration.mark({ class: className }).range(contentFrom, contentTo));
          }
          if (matchTo > contentTo) this.addMarker(ranges, contentTo, matchTo, rule.style, isActive);
        }
      }

      if (lineClasses.length) {
        ranges.push(Decoration.line({ class: lineClasses.join(' ') }).range(line.from));
      }
    }
    return Decoration.set(ranges, true);
  }

  private contentClass(style: MarkdownRuleStyle): string {
    switch (style) {
      case 'bold':
      case 'italic':
      case 'strike':
      case 'inline-code':
      case 'link':
        return `cm-md-${style}`;
      case 'code-block':
        return 'cm-md-code-info';
      default:
        return '';
    }
  }

  private addMarker(ranges: Range<Decoration>[], from: number, to: number, style: MarkdownRuleStyle, isActive: boolean): void {
    if (to <= from) return;
    let classes = 'cm-md-syntax-marker';
    if (this.mode === 'source') {
      classes += ' cm-md-marker-source';
    } else if (style === 'list') {
      classes += ' cm-md-marker-list';
    } else if (!isActive) {
      classes += ' cm-md-marker-hidden';
    }
    ranges.push(Decoration.mark({ class: classes }).range(from, to));
  }
}

const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--text)',
    backgroundColor: 'transparent',
    fontSize: '14px'
  },
  '.cm-scroller': {
    fontFamily: 'ui-monospace,SFMono-Regular,Consolas,monospace',
    lineHeight: '1.8',
    overflow: 'auto'
  },
  '.cm-content': {
    minHeight: '100%',
    padding: '22px 20px',
    caretColor: 'var(--warm)'
  },
  '.cm-line': { padding: '0' },
  '&.cm-focused': { outline: 'none' },
  '.cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--warm) 20%, transparent)'
  },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--warm)' },
  '.cm-activeLine': { backgroundColor: 'transparent' }
});

export function mountMarkdownEditor(host: HTMLElement, options: MarkdownEditorOptions): MarkdownEditorHandle {
  const control: PreviewControl = {
    mode: options.mode,
    compiledRules: compileMarkdownRules(options.rules)
  };
  const plugin = ViewPlugin.fromClass(
    class extends PreviewPlugin {
      constructor(editorView: EditorView) { super(editorView, control); }
    },
    { decorations: value => value.decorations }
  );
  const state = EditorState.create({
    doc: options.value,
    extensions: [
      history(),
      EditorState.tabSize.of(2),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({
        id: 'markdown-editor-input',
        'aria-label': 'Markdown 编辑器',
        spellcheck: 'false',
        autocapitalize: 'off',
        autocorrect: 'off'
      }),
      keymap.of([
        {
          key: 'Tab',
          run: editor => {
            editor.dispatch(editor.state.replaceSelection('  '));
            return true;
          }
        },
        ...defaultKeymap,
        ...historyKeymap
      ]),
      editorTheme,
      EditorView.domEventHandlers({
        compositionend: (_event, editorView) => {
          // The composition transaction itself may not change the document;
          // force a refresh so markers hidden before IME input reappear or hide
          // according to the final cursor line.
          editorView.dispatch({ effects: refreshEffect.of(null) });
          return false;
        }
      }),
      plugin,
      EditorView.updateListener.of(update => {
        if (update.docChanged) options.onChange(update.state.doc.length);
      })
    ]
  });
  const view = new EditorView({ state, parent: host });
  return {
    get composing() { return view.composing; },
    getValue: () => view.state.doc.toString(),
    setMode: mode => {
      control.mode = mode;
      view.dispatch({ effects: refreshEffect.of(null) });
    },
    setRules: rules => {
      control.compiledRules = compileMarkdownRules(rules);
      view.dispatch({ effects: refreshEffect.of(null) });
    },
    focus: () => view.focus(),
    destroy: () => view.destroy()
  };
}
