// Typing aids in Markdown mode (#12). Bracket closing itself is basicSetup's closeBrackets, switched
// by the "Close brackets as you type" setting; this file narrows it to ()[]{}, adds curly quotes,
// and the emoji picker that `:` and a name opens (#286).
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  acceptCompletion,
  autocompletion,
  closeCompletion,
  completionStatus,
  moveCompletionSelection,
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { EditorState, Prec, StateEffect, StateField } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { selectCurlyQuotes, selectEmojiShortcodes, useSettingsStore } from '@/stores/settingsStore';
import { PAIR_BEFORE, PAIRS, curlyQuote, emojiQuery, loadEmojiShortcodes, matchEmoji, straightQuote } from '../utils/smartTyping';

// closeBrackets reads this at the cursor; Markdown defines none of its own, so it replaces the
// defaults (which also pair quotes, ignoring the character before: `5"` would become `5""`)
const PAIR_DATA = [{ closeBrackets: { brackets: Object.keys(PAIRS), before: PAIR_BEFORE } }];

export const markdownPairs = EditorState.languageData.of(() => PAIR_DATA);

// Syntax nodes whose text is never prose (all from @lezer/markdown)
const LITERAL_NODES = new Set([
  'InlineCode',
  'FencedCode',
  'CodeBlock',
  'CodeText',
  'CodeInfo',
  'URL',
  'Autolink',
  'HTMLTag',
  'HTMLBlock',
  'Comment',
  'CommentBlock',
  'ProcessingInstruction',
  'ProcessingInstructionBlock',
  'LinkTitle',
  'LinkLabel',
]);

const FRONT_MATTER_FENCE = /^---[ \t]*$/;

// Line 1 is a fence and the cursor is no further than the closing one; unclosed is not front matter
function inFrontMatter(state: EditorState, pos: number): boolean {
  const { doc } = state;

  if (!FRONT_MATTER_FENCE.test(doc.line(1).text)) return false;

  for (let n = 2; n <= doc.lines; n++) {
    const line = doc.line(n);

    if (FRONT_MATTER_FENCE.test(line.text)) return pos <= line.to;
  }

  return false;
}

const MATH_FENCE = '$$';

// A `$$` block parses as a paragraph here, so walk the cursor's paragraph with the rules of
// math_block in lib/markdown.ts. An unclosed `$$` being typed counts as math.
function inDisplayMath(state: EditorState, pos: number): boolean {
  const { doc } = state;
  const here = doc.lineAt(pos).number;
  let first = here;

  while (first > 1 && doc.line(first - 1).text.trim() !== '') first--;

  let open = false;

  for (let n = first; n < here; n++) {
    const text = doc.line(n).text.trim();

    if (open) open = !text.endsWith(MATH_FENCE);
    else open = text.startsWith(MATH_FENCE) && !(text.length > 4 && text.endsWith(MATH_FENCE));
  }

  return open || doc.line(here).text.trimStart().startsWith(MATH_FENCE);
}

function inLiteral(state: EditorState, pos: number): boolean {
  let node = syntaxTree(state).resolveInner(pos, -1);

  if (LITERAL_NODES.has(node.name)) return true;

  while (node.parent) {
    node = node.parent;

    if (LITERAL_NODES.has(node.name)) return true;
  }

  return inFrontMatter(state, pos) || inDisplayMath(state, pos);
}

// Where the curly quote just typed sits, so Backspace can put back the straight one
const curlyTyped = StateEffect.define<number>();

const curlyAt = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(curlyTyped)) return effect.value;

    if (tr.docChanged || tr.selection) return null;

    return value;
  },
});

const typeCurlyQuote = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== '"' && text !== "'") return false;

  const { state } = view;
  const { main } = state.selection;

  if (!selectCurlyQuotes(useSettingsStore.getState()) || view.composing || state.readOnly) return false;

  if (state.selection.ranges.length > 1 || from !== main.from || to !== main.to) return false;

  if (inLiteral(state, from)) return false;

  const line = state.doc.lineAt(from);
  const curly = curlyQuote(line.text.slice(0, from - line.from), text);

  if (curly === null) return false;

  view.dispatch({
    changes: { from, to, insert: curly },
    selection: { anchor: from + 1 },
    effects: curlyTyped.of(from),
    userEvent: 'input.type',
    scrollIntoView: true,
  });

  return true;
});

// Backspace right after a conversion keeps the quote but makes it straight again
function straightenQuote(view: EditorView): boolean {
  const { state } = view;
  const at = state.field(curlyAt);
  const { main } = state.selection;

  if (at === null || !main.empty || main.head !== at + 1) return false;

  const straight = straightQuote(state.doc.sliceString(at, at + 1));

  if (straight === null) return false;

  view.dispatch({ changes: { from: at, to: at + 1, insert: straight }, selection: { anchor: at + 1 }, userEvent: 'delete.backward' });

  return true;
}

export const curlyQuoteTyping = [curlyAt, typeCurlyQuote, Prec.highest(keymap.of([{ key: 'Backspace', run: straightenQuote }]))];

// The emoji each option inserts, for the column before its name
const emojiOf = new WeakMap<Completion, string>();

async function emojiSource(context: CompletionContext): Promise<CompletionResult | null> {
  const { state, pos } = context;

  if (!selectEmojiShortcodes(useSettingsStore.getState()) || inLiteral(state, pos)) return null;

  const line = state.doc.lineAt(pos);
  const typed = emojiQuery(line.text.slice(0, pos - line.from));

  if (typed === null) return null;

  // `:` and one letter fetch the list; it shows from the second letter on
  if (typed.length < 3) {
    void loadEmojiShortcodes().catch(() => undefined);

    return null;
  }

  const list = await loadEmojiShortcodes().catch(() => null);

  if (list === null) return null;

  const options = matchEmoji(list, typed.slice(1)).map(({ name, emoji }) => {
    const option: Completion = { label: `:${name}:`, apply: emoji };

    emojiOf.set(option, emoji);

    return option;
  });

  return { from: pos - typed.length, options, filter: false };
}

function renderEmoji(completion: Completion): Node | null {
  const emoji = emojiOf.get(completion);

  if (emoji === undefined) return null;

  const cell = document.createElement('span');
  cell.className = 'cm-emojiOption';
  cell.textContent = emoji;
  cell.setAttribute('aria-hidden', 'true');

  return cell;
}

// Escape is the list's only while it shows: a query still pending from the last keystroke would
// otherwise swallow it, and focus mode or the find bar would miss it
function closeEmojiList(view: EditorView): boolean {
  return completionStatus(view.state) === 'active' && closeCompletion(view);
}

const emojiTheme = EditorView.theme({
  '.cm-tooltip.cm-tooltip-autocomplete': {
    background: 'var(--canvas)',
    border: 'none',
    borderRadius: '11px',
    padding: '4px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    fontFamily: 'inherit',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
    borderRadius: '7px',
    padding: '2px 8px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    background: 'var(--accent-muted)',
    color: 'var(--text-primary)',
  },
  '.cm-emojiOption': {
    display: 'inline-block',
    width: '1.75em',
  },
});

/** `:` and a name offer matching emoji; Enter or Tab inserts the selected one (Markdown mode) */
export const emojiCompletion = [
  autocompletion({
    override: [emojiSource],
    defaultKeymap: false,
    interactionDelay: 0,
    icons: false,
    addToOptions: [{ position: 20, render: renderEmoji }],
    tooltipClass: () => 'ml-surface',
  }),
  Prec.highest(
    keymap.of([
      { key: 'ArrowDown', run: moveCompletionSelection(true) },
      { key: 'ArrowUp', run: moveCompletionSelection(false) },
      { key: 'PageDown', run: moveCompletionSelection(true, 'page') },
      { key: 'PageUp', run: moveCompletionSelection(false, 'page') },
      { key: 'Enter', run: acceptCompletion },
      { key: 'Tab', run: acceptCompletion },
      { key: 'Escape', run: closeEmojiList },
    ])
  ),
  EditorState.phrases.of({ Completions: 'Emoji' }),
  emojiTheme,
];
