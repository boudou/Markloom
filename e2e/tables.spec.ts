// Table editing (#308): in Markdown mode, Tab and Shift+Tab move between table cells and tidy the
// table into padded columns; Tab in the last cell adds a row. Outside a table, and in a table inside
// a quote, Tab still indents. Rich text already moves between cells with Tab and Shift+Tab.
import type { Page } from '@playwright/test';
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
