// Table editing (#308): in Markdown mode, Tab and Shift+Tab move between table cells and tidy the
// table into padded columns; Tab in the last cell adds a row. Outside a table, and in a table inside
// a quote, Tab still indents. Rich text already moves between cells with Tab and Shift+Tab. The
// table actions (#309) add, delete and align rows and columns in both editors; they are offered, in the
// command palette and the toolbar's Table menu (#310), only with the caret in a table.
import type { Locator, Page } from '@playwright/test';
import { test, expect, expectNoPreviewInRichText, type MarkloomApp } from './fixtures';

function markdownOnly(reason: string): void {
  test.skip(test.info().project.name === 'rich-text', reason);
}

function richTextOnly(reason: string): void {
  test.skip(test.info().project.name === 'markdown', reason);
}

/** Puts the caret at the start of the source line that contains `text` (Markdown mode) */
async function caretAtLineStart(app: MarkloomApp, text: string): Promise<void> {
  await app.placeCursorAfter(text);
  await app.page.keyboard.press('Home');
}

/** The source lines from the one that starts with `first`, `count` of them */
async function linesFrom(app: MarkloomApp, first: string, count: number): Promise<string[]> {
  const lines = await app.sourceLines();
  const start = lines.findIndex((line) => line.startsWith(first));

  return lines.slice(start, start + count);
}

/** The text of the table cell that holds the caret, in rich text */
function caretCell(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const node = window.getSelection()?.anchorNode ?? null;
    const element = node instanceof Element ? node : (node?.parentElement ?? null);

    return element?.closest('th, td')?.textContent?.trim() ?? null;
  });
}

test.beforeEach(async ({ app }) => {
  await app.openFolder();
  await app.openFile('tables.md');
});

test.afterEach(async ({ app }) => {
  await expectNoPreviewInRichText(app);
});

test('Tab tidies the table and moves to the next cell @tables @editing', async ({ app, page }) => {
  markdownOnly('rich text has no source to tidy');

  await caretAtLineStart(app, '| a | bb |');
  await page.keyboard.press('Tab');

  expect(await linesFrom(app, '| a ', 3)).toEqual(['| a   | bb  |', '| --- | --- |', '| ccc | d   |']);

  await page.keyboard.type('X');

  expect(await linesFrom(app, '| a ', 1)).toEqual(['| a   | Xbb  |']);
  await expect(app.rendered().locator('th')).toContainText(['a', 'Xbb']);
});

test('Shift+Tab in the first cell tidies the table and stays there @tables @editing', async ({ app, page }) => {
  markdownOnly('rich text has no source to tidy');

  await caretAtLineStart(app, '| a | bb |');
  await page.keyboard.press('Shift+Tab');

  expect(await linesFrom(app, '| a ', 3)).toEqual(['| a   | bb  |', '| --- | --- |', '| ccc | d   |']);

  await page.keyboard.type('X');

  expect(await linesFrom(app, '| Xa', 1)).toEqual(['| Xa   | bb  |']);
});

test('Tab in the last cell adds a row and moves into it @tables @editing', async ({ app, page }) => {
  markdownOnly('rich text has no source to tidy');

  await app.placeCursorAfter('| ccc | d |');
  await page.keyboard.press('Tab');

  expect(await linesFrom(app, '| a ', 4)).toEqual(['| a   | bb  |', '| --- | --- |', '| ccc | d   |', '|     |     |']);

  await page.keyboard.type('new');

  const table = app.rendered().locator('table').first();

  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.locator('tbody tr').last().locator('td').first()).toHaveText('new');
});

test('Tidying keeps column alignment @tables', async ({ app, page }) => {
  markdownOnly('rich text has no source to tidy');

  await caretAtLineStart(app, '| Left | Centre | Right |');
  await page.keyboard.press('Tab');

  expect(await linesFrom(app, '| Left', 3)).toEqual([
    '| Left | Centre | Right |',
    '| :--- | :----: | ----: |',
    '| lime | kiwi   | 12    |',
  ]);
  await expect(app.rendered().locator('th', { hasText: 'Centre' })).toHaveCSS('text-align', 'center');
  await expect(app.rendered().locator('th', { hasText: 'Right' })).toHaveCSS('text-align', 'right');
});

test('Escaped pipes stay in their cells, and a short row gets empty cells @tables', async ({ app, page }) => {
  markdownOnly('rich text has no source to tidy');

  await caretAtLineStart(app, '| Expression | Code |');
  await page.keyboard.press('Tab');

  expect(await linesFrom(app, '| Expression', 4)).toEqual([
    '| Expression | Code   |',
    '| ---------- | ------ |',
    '| x \\| y     | `a\\|b` |',
    '| short      |        |',
  ]);

  const table = app.rendered().locator('table', { has: page.locator('th', { hasText: 'Expression' }) });

  await expect(table.locator('td')).toHaveText(['x | y', 'a|b', 'short', '']);
});

test('Wide characters count as two columns @tables', async ({ app, page }) => {
  markdownOnly('rich text has no source to tidy');

  await caretAtLineStart(app, '| Name | Mark |');
  await page.keyboard.press('Tab');

  expect(await linesFrom(app, '| Name', 4)).toEqual(['| Name | Mark |', '| ---- | ---- |', '| 名前 | 👍   |', '| abc  | 👨‍👩‍👧   |']);
});

test('One undo restores the table and the caret @tables @editing', async ({ app, page }) => {
  markdownOnly('rich text has no source to tidy');

  await caretAtLineStart(app, '| a | bb |');
  await page.keyboard.press('Tab');
  await expect.poll(() => linesFrom(app, '| a ', 1)).toEqual(['| a   | bb  |']);
  await page.keyboard.press('ControlOrMeta+z');

  expect(await linesFrom(app, '| a ', 3)).toEqual(['| a | bb |', '|-|-|', '| ccc | d |']);

  await page.keyboard.type('Y');

  expect(await linesFrom(app, 'Y| a ', 1)).toEqual(['Y| a | bb |']);
});

test('Tab still indents outside a table and in a quoted table @tables @editing', async ({ app, page }) => {
  markdownOnly('rich text has no source indentation');

  await caretAtLineStart(app, '> | q1 | q2 |');
  await page.keyboard.press('Tab');

  const quoted = await app.sourceLines();

  expect(quoted).toContain('> | Quoted | Table |');
  expect(quoted.find((line) => line.includes('| q1 | q2 |'))).toMatch(/^\s+> \| q1 \| q2 \|$/);

  await caretAtLineStart(app, 'Closing paragraph.');
  await page.keyboard.press('Tab');

  expect((await app.sourceLines()).find((line) => line.includes('Closing paragraph.'))).toMatch(/^\s+Closing paragraph\.$/);
});

test('Rich text: Tab and Shift+Tab move between cells @tables @rich-text', async ({ app, page }) => {
  richTextOnly('the Markdown-mode tests above cover the source editor');

  await app.rendered().locator('th', { hasText: /^\s*a\s*$/ }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Tab');
  await expect.poll(() => caretCell(page)).toBe('bb');

  await page.keyboard.press('Tab');
  await expect.poll(() => caretCell(page)).toBe('ccc');

  await page.keyboard.press('Shift+Tab');
  await expect.poll(() => caretCell(page)).toBe('bb');

  // Moving between cells is not an edit
  await expect(page.getByRole('tablist', { name: 'Open documents' }).getByRole('tab', { name: 'tables.md', exact: true })).toBeVisible();
});

// Table actions (#309), from the command palette with the caret in the grid table's middle cell (a2)

const GRID = ['| H1  | H2  | H3  |', '| --- | --- | --- |', '| a1  | a2  | a3  |', '| b1  | b2  | b3  |'];

const EMPTY_ROW = '|     |     |     |';

interface TableActionCase {
  label: string;
  /** The grid table's source afterwards */
  source: string[];
  /** The body cell (row, column) that holds the caret afterwards */
  caret: [number, number];
}

const TABLE_ACTION_CASES: TableActionCase[] = [
  { label: 'Insert row above', source: [GRID[0], GRID[1], EMPTY_ROW, GRID[2], GRID[3]], caret: [0, 1] },
  { label: 'Insert row below', source: [GRID[0], GRID[1], GRID[2], EMPTY_ROW, GRID[3]], caret: [1, 1] },
  { label: 'Delete row', source: [GRID[0], GRID[1], GRID[3]], caret: [0, 1] },
  {
    label: 'Insert column left',
    source: ['| H1  |     | H2  | H3  |', '| --- | --- | --- | --- |', '| a1  |     | a2  | a3  |', '| b1  |     | b2  | b3  |'],
    caret: [0, 1],
  },
  {
    label: 'Insert column right',
    source: ['| H1  | H2  |     | H3  |', '| --- | --- | --- | --- |', '| a1  | a2  |     | a3  |', '| b1  | b2  |     | b3  |'],
    caret: [0, 2],
  },
  { label: 'Delete column', source: ['| H1  | H3  |', '| --- | --- |', '| a1  | a3  |', '| b1  | b3  |'], caret: [0, 1] },
  { label: 'Align column left', source: [GRID[0], '| --- | :-- | --- |', GRID[2], GRID[3]], caret: [0, 1] },
  { label: 'Align column center', source: [GRID[0], '| --- | :-: | --- |', GRID[2], GRID[3]], caret: [0, 1] },
  { label: 'Align column right', source: [GRID[0], '| --- | --: | --- |', GRID[2], GRID[3]], caret: [0, 1] },
  { label: 'Format table', source: GRID, caret: [0, 1] },
];

/** Runs a command palette entry by its exact label */
async function runCommand(page: Page, label: string): Promise<void> {
  await page.keyboard.press('ControlOrMeta+Shift+p');
  await page.getByRole('combobox', { name: 'Command' }).fill(label);
  await expect(page.getByRole('listbox', { name: 'Commands' }).getByRole('option').first()).toContainText(label, { timeout: 3_000 });
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
}

/** Puts the caret at the start of the grid table's middle cell (Markdown) or the end of it (rich text) */
async function caretInMiddleCell(app: MarkloomApp): Promise<void> {
  if (app.editorMode === 'wysiwyg') {
    await app.placeCursorAfter('a2');

    return;
  }

  await caretAtLineStart(app, '| a1 | a2 |');

  // `| a1 | ` comes before the cell
  for (let step = 0; step < 7; step++) await app.page.keyboard.press('ArrowRight');
}

/**
 * The table with every run of spaces and of dashes cut to one. Rich text writes an edited table
 * through remark, which pads each column to its widest cell, where Markdown mode pads every column
 * to at least three.
 */
function unpadded(lines: string[]): string[] {
  return lines.map((line) => line.replace(/-+/g, '-').replace(/ +/g, ' '));
}

/** The grid table's source: the editor's lines in Markdown mode, the saved file in rich text */
async function gridSource(app: MarkloomApp): Promise<string[]> {
  let lines: string[];

  if (app.editorMode === 'split') lines = await app.sourceLines();
  else {
    await app.save();
    lines = (await app.readFile('tables.md')).split('\n');
  }

  const start = lines.findIndex((line) => line.startsWith('| H1'));
  const end = lines.findIndex((line, index) => index > start && !line.startsWith('|'));

  return lines.slice(start, end);
}

function gridTable(app: MarkloomApp): Locator {
  return app.rendered().locator('table', { has: app.page.locator('th', { hasText: 'H1' }) });
}

/** The grid table's body rows (rich text keeps its header row in the tbody) */
function bodyRows(app: MarkloomApp): Locator {
  return gridTable(app).locator('tr', { has: app.page.locator('td') });
}

for (const { label, source, caret } of TABLE_ACTION_CASES) {
  test(`${label} edits the table around the caret @tables @editing`, async ({ app, page }) => {
    if (label === 'Format table') markdownOnly('rich text always writes formatted tables, so it lists no Format table');

    await caretInMiddleCell(app);
    await runCommand(page, label);
    await page.keyboard.type('X');

    const [row, column] = caret;

    await expect(bodyRows(app).nth(row).locator('td').nth(column)).toContainText('X');

    // Take the typing back out, so the source shows the action alone
    await page.keyboard.press('Backspace');

    if (app.editorMode === 'split') expect(await gridSource(app)).toEqual(source);
    else expect(unpadded(await gridSource(app))).toEqual(unpadded(source));
  });
}

test('One undo takes back a table action @tables @editing', async ({ app, page }) => {
  await caretInMiddleCell(app);
  await runCommand(page, 'Insert column right');
  await expect(gridTable(app).locator('th')).toHaveCount(4);
  await page.keyboard.press('ControlOrMeta+z');

  await expect(gridTable(app).locator('th')).toHaveText(['H1', 'H2', 'H3']);
  await expect(gridTable(app).locator('td')).toHaveText(['a1', 'a2', 'a3', 'b1', 'b2', 'b3']);

  if (app.editorMode === 'split') expect(await linesFrom(app, '| H1', 4)).toEqual(['| H1 | H2 | H3 |', '|---|---|---|', '| a1 | a2 | a3 |', '| b1 | b2 | b3 |']);
});

test('Align column center centres the column @tables', async ({ app, page }) => {
  await caretInMiddleCell(app);
  await runCommand(page, 'Align column center');

  await expect(gridTable(app).locator('th', { hasText: 'H2' })).toHaveCSS('text-align', 'center');
  await expect(gridTable(app).locator('td', { hasText: 'b2' })).toHaveCSS('text-align', 'center');
  await expect(gridTable(app).locator('td', { hasText: 'b1' })).not.toHaveCSS('text-align', 'center');
});

test('The header row and the only column stay @tables @editing', async ({ app, page }) => {
  await app.placeCursorAfter('H2');
  await runCommand(page, 'Delete row');
  await runCommand(page, 'Insert row above');

  await expect(gridTable(app).locator('th')).toHaveText(['H1', 'H2', 'H3']);
  await expect(bodyRows(app)).toHaveCount(2);

  await runCommand(page, 'Delete column');
  await runCommand(page, 'Delete column');
  await runCommand(page, 'Delete column');

  await expect(gridTable(app).locator('th')).toHaveCount(1);
});

/** The formatting toolbar's Table menu button */
function tableMenuButton(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Formatting' }).getByRole('button', { name: 'Table', exact: true });
}

/** The palette's entries for `query`, with the palette left open */
async function paletteOptions(page: Page, query: string): Promise<Locator> {
  await page.keyboard.press('ControlOrMeta+Shift+p');
  await page.getByRole('combobox', { name: 'Command' }).fill(query);

  return page.getByRole('listbox', { name: 'Commands' }).getByRole('option');
}

test('Outside a table the Table menu is disabled and the palette lists no table actions @tables', async ({ app, page }) => {
  await app.placeCursorAfter('Closing paragraph.');
  await expect(tableMenuButton(page)).toBeDisabled();

  const options = await paletteOptions(page, 'Insert row');

  // The palette still lists "Insert table", which comes from the Insert group
  await expect(options.filter({ hasText: /Insert row/ })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Command' }).fill('column');
  await expect(options).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('Inside a table the palette lists the table actions @tables', async ({ app, page }) => {
  await caretInMiddleCell(app);
  await expect(tableMenuButton(page)).toBeEnabled();

  const options = await paletteOptions(page, 'Insert row');

  await expect(options.filter({ hasText: /Insert row/ })).toHaveCount(2);
  await page.keyboard.press('Escape');

  // Leaving the table takes them away again
  await app.placeCursorAfter('Closing paragraph.');
  await expect(tableMenuButton(page)).toBeDisabled();
  await expect((await paletteOptions(page, 'Insert row')).filter({ hasText: /Insert row/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('A caret restored inside a table still leaves the menu when a click moves it out @tables', async ({ app, page }) => {
  markdownOnly('Markdown mode restores the caret into an unfocused editor');

  await caretInMiddleCell(app);
  await expect(tableMenuButton(page)).toBeEnabled();

  // Back on the document, the editor opens with the caret restored into the table, unfocused
  await app.openFile('notes.md');
  await app.tab('tables.md').click();
  await expect(tableMenuButton(page)).toBeEnabled();

  // One click, with no key presses or clicks before it that could move the caret through a table
  const source = page.getByLabel('Markdown source');
  const closing = source.locator('.cm-line', { hasText: 'Closing paragraph.' });

  await source.hover();
  await expect(async () => {
    await page.mouse.wheel(0, 2000);
    await expect(closing).toBeVisible({ timeout: 500 });
  }).toPass();
  await closing.click();
  await expect(tableMenuButton(page)).toBeDisabled();
});

test('The Table menu adds a row and hands focus back to the document @tables @editing', async ({ app, page }) => {
  await caretInMiddleCell(app);
  await tableMenuButton(page).click();
  await page.getByRole('menuitem', { name: 'Insert row below', exact: true }).click();
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(app.editingSurface()).toBeFocused();

  await expect(bodyRows(app)).toHaveCount(3);
  await page.keyboard.type('X');
  await expect(bodyRows(app).nth(1).locator('td').nth(1)).toContainText('X');
});

test('The Table menu lists Format table in Markdown mode only @tables', async ({ app, page }) => {
  await caretInMiddleCell(app);
  await tableMenuButton(page).click();

  const items = page.getByRole('menu').getByRole('menuitem');

  await expect(items.first()).toHaveText('Insert row above');
  await expect(items.filter({ hasText: 'Format table' })).toHaveCount(app.editorMode === 'wysiwyg' ? 0 : 1);
  await expect(items).toHaveCount(app.editorMode === 'wysiwyg' ? 9 : 10);
  await page.keyboard.press('Escape');
});

test('Keyboard: arrow keys reach the Table menu, Escape returns to its button @tables', async ({ app, page }) => {
  await caretInMiddleCell(app);

  const insert = page.getByRole('toolbar', { name: 'Formatting' }).getByRole('button', { name: 'Insert', exact: true });

  await insert.focus();
  await page.keyboard.press('ArrowRight');
  await expect(tableMenuButton(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Insert row above', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(tableMenuButton(page)).toBeFocused();
});

test('Rich text lists no Format table @tables @rich-text', async ({ app, page }) => {
  richTextOnly('Markdown mode formats tables');

  await caretInMiddleCell(app);

  const options = await paletteOptions(page, 'Format table');

  await expect(options.filter({ hasText: /Format table/ })).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Command' }).fill('Align column');
  await expect(options).toHaveCount(3);
  await page.keyboard.press('Escape');
});

test('Rich text: Insert > Table writes plain delimiters @tables @insert @rich-text', async ({ app, page }) => {
  richTextOnly('Markdown mode inserts a fixed snippet');

  await app.placeCursorAfter('Closing paragraph.');
  await app.insert('Table');
  await page.keyboard.type('After');
  await app.save();

  const saved = await app.readFile('tables.md');
  const inserted = saved.slice(saved.indexOf('Closing paragraph.'));

  expect(inserted).toMatch(/^\| -+ \| -+ \| -+ \|$/m);
  expect(inserted).not.toContain(':-');
});
