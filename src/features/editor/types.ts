import type { SearchEngine } from '@/features/find-replace/engine';
import type { EditorMode } from '@/stores/appStore';

/** Formatting actions shared by the toolbar, shortcuts and both editors */
export type MarkdownAction =
  | 'bold'
  | 'italic'
  | 'strikethrough'
  | 'code'
  | 'link'
  | 'image'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'paragraph'
  | 'ul'
  | 'ol'
  | 'checkbox'
  | 'quote'
  | 'hr'
  | 'table'
  | 'codeblock'
  | TableAction;

/** Edits to the table that holds the caret; outside a table they do nothing */
export type TableAction =
  | 'tableRowAbove'
  | 'tableRowBelow'
  | 'tableDeleteRow'
  | 'tableColLeft'
  | 'tableColRight'
  | 'tableDeleteCol'
  | 'tableAlignLeft'
  | 'tableAlignCenter'
  | 'tableAlignRight'
  | 'tableFormat';

/** The table actions in menu order, for the command palette and the toolbar */
export const TABLE_ACTIONS: readonly { id: TableAction; label: string }[] = [
  { id: 'tableRowAbove', label: 'Insert row above' },
  { id: 'tableRowBelow', label: 'Insert row below' },
  { id: 'tableDeleteRow', label: 'Delete row' },
  { id: 'tableColLeft', label: 'Insert column left' },
  { id: 'tableColRight', label: 'Insert column right' },
  { id: 'tableDeleteCol', label: 'Delete column' },
  { id: 'tableAlignLeft', label: 'Align column left' },
  { id: 'tableAlignCenter', label: 'Align column center' },
  { id: 'tableAlignRight', label: 'Align column right' },
  { id: 'tableFormat', label: 'Format table' },
];

export type TableActionEntry = (typeof TABLE_ACTIONS)[number];

// Rich text always writes formatted tables, so it has nothing to format
const RICH_TEXT_TABLE_ACTIONS: readonly TableActionEntry[] = TABLE_ACTIONS.filter(({ id }) => id !== 'tableFormat');

/** The table actions on offer in `mode`, in menu order */
export function tableActionsFor(mode: EditorMode): readonly TableActionEntry[] {
  return mode === 'wysiwyg' ? RICH_TEXT_TABLE_ACTIONS : TABLE_ACTIONS;
}

export function isTableAction(action: MarkdownAction): action is TableAction {
  return TABLE_ACTIONS.some((entry) => entry.id === action);
}

/** The boolean keys of FormatState: the toolbar's on/off states */
export type FormatFlag = { [K in keyof FormatState]: FormatState[K] extends boolean ? K : never }[keyof FormatState];

/** What applies at the cursor, so the toolbar can show it */
export interface FormatState {
  bold: boolean;
  italic: boolean;
  strikethrough: boolean;
  code: boolean;
  link: boolean;
  /** 0 = body text, 1-6 = heading level */
  heading: number;
  list: 'ul' | 'ol' | 'checkbox' | null;
  quote: boolean;
  /** The caret is in a table the table actions can edit */
  table: boolean;
}

export const EMPTY_FORMAT_STATE: FormatState = {
  bold: false,
  italic: false,
  strikethrough: false,
  code: false,
  link: false,
  heading: 0,
  list: null,
  quote: false,
  table: false,
};

export function sameFormatState(a: FormatState, b: FormatState): boolean {
  // SAFETY: format states are copies of EMPTY_FORMAT_STATE, so their keys are exactly keyof FormatState.
  return (Object.keys(a) as (keyof FormatState)[]).every((key) => a[key] === b[key]);
}

/** What an editor exposes to the shared toolbar */
export interface EditorCommands {
  run: (action: MarkdownAction) => void;
  /** Drives the shared Find bar */
  search: SearchEngine;
  /** Inserts a markdown snippet (e.g. a fenced Mermaid block) at the cursor */
  insert: (markdown: string) => void;
  /** Puts keyboard focus back in the document, e.g. after a toolbar menu closes */
  focus: () => void;
  /** Writes any edit the editor still holds into the tabs store, synchronously. Called before the store's text or dirty state is read (save, export, close). */
  flush: () => void;
  /** The Markdown of the current selection, read from editor state; '' when nothing is selected */
  selectionMarkdown: () => string;
}
