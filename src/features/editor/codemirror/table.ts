// GFM tables in the source editor (#308): Tab and Shift+Tab move between cells, and every move
// tidies the table into padded columns. Cells come from the parse tree, never from splitting a
// line on `|`: an escaped `\|` is cell text, as the preview renders it.
import { EditorSelection, Prec, type EditorState } from '@codemirror/state';
import { keymap, type EditorView } from '@codemirror/view';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';

export type Align = 'left' | 'center' | 'right' | null;

export interface TableModel {
  /** Start of the table's first line and end of its last */
  from: number;
  to: number;
  /** The header row, then the body rows; the delimiter line is `align` */
  rows: string[][];
  align: Align[];
  /** The cell that holds the caret, as indexes into `rows` (the delimiter line counts as the header) */
  row: number;
  col: number;
}

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>;

interface SplitRow {
  cells: string[];
  /** Whether an empty edge cell before the first pipe was dropped */
  lead: boolean;
}

interface Layout {
  text: string;
  /** Where each cell's text starts in `text`, by row and column */
  starts: number[][];
}

/** The narrowest delimiter cell GFM tools write (`---`, `:-:`) */
const MIN_WIDTH = 3;

/** Emoji, and the East Asian wide and fullwidth ranges, take two columns in a monospace font */
const WIDE = /\p{Extended_Pictographic}|[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u;

/** Containers whose line prefixes (`> `, list indents) this slice doesn't rewrite */
const CONTAINERS = new Set(['Blockquote', 'ListItem']);

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The columns `text` takes in a monospace font: two per wide grapheme, one per other grapheme */
export function displayWidth(text: string): number {
  let width = 0;

  for (const { segment } of graphemes.segment(text)) width += WIDE.test(segment) ? 2 : 1;

  return width;
}

/**
 * Splits a row at its pipes (offsets into `text`). A pipe at either edge only closes the row, as in
 * the GFM parser.
 */
function splitRow(text: string, pipes: number[]): SplitRow {
  const bounds = [-1, ...pipes, text.length];
  const cells: string[] = [];

  for (let i = 0; i + 1 < bounds.length; i++) cells.push(text.slice(bounds[i] + 1, bounds[i + 1]).trim());

  const lead = pipes.length > 0 && cells[0] === '';

  if (lead) cells.shift();

  if (pipes.length > 0 && cells[cells.length - 1] === '') cells.pop();

  return { cells, lead };
}

/** The column of the cell that holds `offset` in a row split by `pipes` */
function columnAt(offset: number, pipes: number[], lead: boolean, cellCount: number): number {
  let before = 0;

  for (const pipe of pipes) if (pipe < offset) before++;

  return Math.max(0, Math.min(cellCount - 1, before - (lead ? 1 : 0)));
}

function alignOf(cell: string): Align {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');

  if (left && right) return 'center';

  if (left) return 'left';

  return right ? 'right' : null;
}

/** The table node that holds `pos`, unless it sits in a quote or a list item */
function tableNodeAt(state: EditorState, pos: number): SyntaxNode | null {
  const tree = ensureSyntaxTree(state, state.doc.length, 100) ?? syntaxTree(state);

  for (const side of [-1, 1] as const) {
    let table: SyntaxNode | null = null;

    for (let node: SyntaxNode | null = tree.resolve(pos, side); node; node = node.parent) {
      if (node.name === 'Table') table = node;
      else if (table && CONTAINERS.has(node.name)) return null;
    }

    if (table) return table;
  }

  return null;
}

/** The GFM table around `pos` with its cells and the caret's cell, or null outside a table */
export function tableAt(state: EditorState, pos: number): TableModel | null {
  const table = tableNodeAt(state, pos);

  if (!table) return null;

  const { doc } = state;
  const rows: string[][] = [];
  let align: Align[] = [];
  let row = 0;
  let col = 0;

  for (let child = table.firstChild; child; child = child.nextSibling) {
    const text = doc.sliceString(child.from, child.to);
    const isDelimiterLine = child.name === 'TableDelimiter';
    const pipes: number[] = [];

    if (isDelimiterLine) {
      for (let i = text.indexOf('|'); i >= 0; i = text.indexOf('|', i + 1)) pipes.push(i);
    } else {
      for (let cell = child.firstChild; cell; cell = cell.nextSibling) {
        if (cell.name === 'TableDelimiter') pipes.push(cell.from - child.from);
      }
    }

    const { cells, lead } = splitRow(text, pipes);
    const holdsCaret = doc.lineAt(child.from).number === doc.lineAt(pos).number;

    if (isDelimiterLine) align = cells.map(alignOf);
    else rows.push(cells);

    if (holdsCaret) {
      row = Math.max(0, rows.length - 1);
      col = columnAt(pos - child.from, pipes, lead, cells.length);
    }
  }

  return { from: doc.lineAt(table.from).from, to: doc.lineAt(table.to).to, rows, align, row, col };
}

function delimiterCell(align: Align, width: number): string {
  if (align === 'center') return `:${'-'.repeat(width - 2)}:`;

  if (align === 'left') return `:${'-'.repeat(width - 1)}`;

  if (align === 'right') return `${'-'.repeat(width - 1)}:`;

  return '-'.repeat(width);
}

/**
 * Lays the table out in padded columns. The header and delimiter keep the header's column count
 * (GFM needs them equal); a short row gets empty cells and a long one keeps its extra cells.
 */
function layout(rows: string[][], align: Align[]): Layout {
  const columns = rows[0]?.length ?? 0;
  const padded = rows.map((cells) => (cells.length < columns ? [...cells, ...Array<string>(columns - cells.length).fill('')] : cells));
  const widths: number[] = [];

  for (const cells of padded) {
    cells.forEach((cell, index) => {
      widths[index] = Math.max(widths[index] ?? MIN_WIDTH, displayWidth(cell));
    });
  }

  const lines: string[] = [];
  const starts: number[][] = [];
  let offset = 0;

  // Takes cells already padded to their column's width; returns where each one starts
  const addLine = (cells: string[]): number[] => {
    const cellStarts: number[] = [];
    let line = '|';

    for (const cell of cells) {
      cellStarts.push(offset + line.length + 1);
      line += ` ${cell} |`;
    }

    lines.push(line);
    offset += line.length + 1;

    return cellStarts;
  };

  padded.forEach((cells, index) => {
    starts.push(addLine(cells.map((cell, column) => cell + ' '.repeat(widths[column] - displayWidth(cell)))));

    if (index === 0) addLine(widths.slice(0, columns).map((width, column) => delimiterCell(align[column] ?? null, width)));
  });

  return { text: lines.join('\n'), starts };
}

/** The table as padded, aligned Markdown */
export function formatTable(model: TableModel): string {
  return layout(model.rows, model.align).text;
}

/** Formats the table around the caret and moves to the next (`1`) or previous (`-1`) cell */
function moveCell(view: EditorView, step: 1 | -1): boolean {
  const { state } = view;

  if (state.selection.ranges.length > 1) return false;

  const model = tableAt(state, state.selection.main.head);

  if (!model || model.rows.length === 0) return false;

  const columns = model.rows[0].length;
  const rows = [...model.rows];
  const rowLength = (index: number) => Math.max(columns, rows[index].length);
  let { row, col } = model;

  if (step === 1) {
    if (col + 1 < rowLength(row)) col++;
    else if (row + 1 < rows.length) [row, col] = [row + 1, 0];
    else {
      // Tab in the last cell starts a new row
      rows.push(Array<string>(columns).fill(''));
      [row, col] = [rows.length - 1, 0];
    }
  } else if (col > 0) col--;
  else if (row > 0) [row, col] = [row - 1, rowLength(row - 1) - 1];

  const { text, starts } = layout(rows, model.align);
  const anchor = model.from + starts[row][col];

  if (text === state.sliceDoc(model.from, model.to)) {
    view.dispatch({ selection: EditorSelection.cursor(anchor), scrollIntoView: true });

    return true;
  }

  // One transaction, so one Ctrl+Z restores the table and the caret
  view.dispatch({
    changes: { from: model.from, to: model.to, insert: text },
    selection: EditorSelection.cursor(anchor),
    scrollIntoView: true,
    userEvent: 'input.format',
  });

  return true;
}

export const nextTableCell = (view: EditorView): boolean => moveCell(view, 1);

export const prevTableCell = (view: EditorView): boolean => moveCell(view, -1);

/** Above Tab's indentation; listed after `linkUrlStep`, so a new link's Tab step still wins */
export const tableKeymap = Prec.high(
  keymap.of([
    { key: 'Tab', run: nextTableCell },
    { key: 'Shift-Tab', run: prevTableCell },
  ])
);
