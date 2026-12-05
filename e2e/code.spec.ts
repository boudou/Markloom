// Syntax colours in code blocks (#212): rich text, opened on its own, colours the same languages
// as the preview, keeps colouring as you type, and leaves unlabelled or unknown languages plain.
import type { Locator, Page } from '@playwright/test';
import { test, expect, expectNoPreviewInRichText, FOLDER_NAME, type MarkloomApp } from './fixtures';

declare global {
  interface Window {
    /** Durations (ms) of the rich-text highlight passes since counting started */
    __e2eHighlightPasses?: number[];
  }
}

/** The light palette's --hl-* colours in globals.css */
const KEYWORD = 'rgb(175, 0, 219)';

const STRING = 'rgb(163, 21, 21)';

const ATTRIBUTE = 'rgb(38, 127, 153)';

const SYMBOL = 'rgb(0, 16, 128)';

function block(app: MarkloomApp, text: string): Locator {
  return app.rendered().locator('pre', { hasText: text });
}

function color(locator: Locator): Promise<string> {
  return locator.evaluate((element) => getComputedStyle(element).color);
}

/** Counts the highlight plugin's full passes from now on: each is a `markloom:code-highlight` measure */
async function countHighlightPasses(page: Page): Promise<void> {
  await page.evaluate(() => {
    const passes: number[] = [];

    window.__e2eHighlightPasses = passes;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (entry.name === 'markloom:code-highlight') passes.push(entry.duration);
    }).observe({ type: 'measure' });
  });
}

function highlightPasses(page: Page): Promise<number[]> {
  return page.evaluate(() => window.__e2eHighlightPasses ?? []);
}

/** Writes a new file into the test folder, as another program would */
async function createFolderFile(page: Page, name: string, text: string): Promise<void> {
  await page.evaluate(
    async ([folderName, fileName, content]) => {
      const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(folderName);
      const writable = await (await directory.getFileHandle(fileName, { create: true })).createWritable();

      await writable.write(content);
      await writable.close();
    },
    [FOLDER_NAME, name, text] as const
  );
}

test.beforeEach(async ({ app }) => {
  await app.page.emulateMedia({ colorScheme: 'light' });
  await app.openFolder();
  await app.openFile('code.md');
});

test.afterEach(async ({ app }) => {
  await expectNoPreviewInRichText(app);
});

test('ts, python and json blocks show the preview colours @code', async ({ app }) => {
  const ts = block(app, 'interface Owl').locator('.hljs-keyword');

  // The grammars load lazily; the block colours in once they arrive
  await expect(ts).toHaveText('interface');
  expect(await color(ts)).toBe(KEYWORD);

  const python = block(app, 'def hoot');

  await expect(python.locator('.hljs-keyword')).toHaveText(['def', 'return']);
  expect(await color(python.locator('.hljs-string'))).toBe(STRING);

  const json = block(app, '"owl"');

  await expect(json.locator('.hljs-attr')).toHaveText('"owl"');
  expect(await color(json.locator('.hljs-attr'))).toBe(ATTRIBUTE);
});

test('nested scopes take the innermost colour, as in the preview @code', async ({ app }) => {
  // The default value inside the parameter list is a number, not grey parameter text
  const number = block(app, 'def hoot').locator('.hljs-number');

  await expect(number).toHaveText('3');
  expect(await color(number)).toBe(STRING);

  // Inside a template interpolation: the substitution is a symbol, the number inside it a number
  const template = block(app, 'const call');

  await expect(template.locator('.hljs-number')).toHaveText('1');
  expect(await color(template.locator('.hljs-number'))).toBe(STRING);
  expect(await color(template.locator('.hljs-subst').first())).toBe(SYMBOL);

  // A string inside a preprocessor line keeps the string colour; the keyword the meta one
  const include = block(app, '#include');

  await expect(include.locator('.hljs-string')).toHaveText('<stdio.h>');
  expect(await color(include.locator('.hljs-string'))).toBe(STRING);
  expect(await color(include.locator('.hljs-keyword'))).toBe(SYMBOL);
});

test('a find match inside a nested token keeps the token colour (#277) @code @editing', async ({ app, page }) => {
  const template = block(app, 'const call');
  // `${count + ` is one run in two scopes, the substitution inside the string
  const subst = template.locator('.hljs-subst');

  await expect(subst.first()).toContainText('count');
  await app.editingSurface().click();
  await page.keyboard.press('ControlOrMeta+f');

  const bar = page.getByRole('search', { name: 'Find in document' });

  await expect(bar.getByRole('textbox', { name: 'Find' })).toBeFocused();
  await page.keyboard.type('count');
  await expect(bar).toContainText('1 of 1');

  const match = app.editingSurface().locator(app.editorMode === 'split' ? '.cm-searchMatch' : '.rt-find-match');

  await expect(match).toHaveText('count');

  // Every piece of the run, the match's included, keeps the substitution nested in the string
  for (const piece of await subst.all()) {
    expect(await piece.evaluate((element) => element.parentElement?.closest('.hljs-string') instanceof Element)).toBe(true);
    expect(await color(piece)).toBe(SYMBOL);
  }

  if (app.editorMode === 'wysiwyg') {
    // The match is painted, and its word is a substitution piece of its own, in the symbol colour
    expect(await match.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');

    const word = subst.filter({ hasText: /^count$/ });

    await expect(word).toHaveCount(1);
    expect(await color(word)).toBe(SYMBOL);
  }
});

test('unlabelled and unknown-language blocks stay plain @code', async ({ app }) => {
  // Wait for the grammars, so plain means "not coloured", not "not loaded yet"
  await expect(block(app, 'interface Owl').locator('.hljs-keyword')).toHaveText('interface');

  await expect(block(app, 'plain unlabelled block').locator('[class*="hljs-"]')).toHaveCount(0);
  await expect(block(app, 'plain unknown language').locator('[class*="hljs-"]')).toHaveCount(0);
});

test('typing in a code block keeps its colours and the caret @code @editing', async ({ app, page }) => {
  const typed = block(app, 'let typing');

  await expect(typed.locator('.hljs-keyword')).toHaveText('let');

  if (app.editorMode === 'split') await app.placeCursorAfter('let typing = 1;');
  else {
    await typed.click();
    await page.keyboard.press('End');
  }

  await page.keyboard.press('Enter');
  await page.keyboard.type('const added = 2; // end');

  await expect(typed.locator('.hljs-keyword')).toHaveText(['let', 'const']);
  await expect(typed.locator('.hljs-comment')).toHaveText('// end');
  await expect(typed).toContainText('let typing = 1;\nconst added = 2; // end');

  await app.save();
  expect(await app.readFile('code.md')).toContain('```ts\nlet typing = 1;\nconst added = 2; // end\n```');
});

test('typing outside a code block runs no highlight pass (#276) @code @editing', async ({ app, page }) => {
  test.skip(app.editorMode !== 'wysiwyg', 'the highlight plugin runs in rich text only; the preview colours code on its own render');

  await expect(block(app, 'interface Owl').locator('.hljs-keyword')).toHaveText('interface');
  await countHighlightPasses(page);

  await app.placeCursorAfter('Code colours');
  await page.keyboard.type(' and more');
  await expect(app.rendered().locator('h1')).toHaveText('Code colours and more');
  // Longer than the 150 ms catch-up, so a pass that was only delayed would have run
  await page.waitForTimeout(500);
  expect(await highlightPasses(page)).toEqual([]);

  // The counter does count: an edit in a code block runs a pass
  const typed = block(app, 'let typing');

  await typed.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' // x');
  await expect(typed.locator('.hljs-comment')).toHaveText('// x');
  await expect.poll(async () => (await highlightPasses(page)).length).toBeGreaterThan(0);
});

test('stepping through find matches and recounting run no highlight pass (#295) @code @editing', async ({ app, page }) => {
  test.skip(app.editorMode !== 'wysiwyg', 'the highlight plugin runs in rich text only; the preview colours code on its own render');

  await expect(block(app, 'interface Owl').locator('.hljs-keyword')).toHaveText('interface');
  // In the heading, above every match: find counts from the caret, and a click in the middle of
  // the page lands below some matches where the fonts are smaller (Linux)
  await app.placeCursorAfter('Code colours');
  await page.keyboard.press('ControlOrMeta+f');

  const bar = page.getByRole('search', { name: 'Find in document' });
  const find = bar.getByRole('textbox', { name: 'Find' });

  await expect(find).toBeFocused();
  // `hoots`, `hoot(`, `"hoo"` and `` `hoo ``: every match is in a code block
  await page.keyboard.type('hoo');
  await expect(bar).toContainText('1 of 4');
  await countHighlightPasses(page);

  // The current match moves; the match edges, which cut the colour runs, stay
  await page.keyboard.press('Enter');
  await expect(bar).toContainText('2 of 4');
  await page.keyboard.press('Enter');
  await expect(bar).toContainText('3 of 4');
  await page.keyboard.press('Shift+Enter');
  await expect(bar).toContainText('2 of 4');

  // An edit outside the code blocks: the recount after the pause finds the same matches
  await app.placeCursorAfter('Code colours');
  await page.keyboard.type(' x');
  await expect(app.rendered().locator('h1')).toHaveText('Code colours x');
  await page.waitForTimeout(500);
  expect(await highlightPasses(page)).toEqual([]);

  // The counter does count: a new query moves the edges
  await find.click();
  await page.keyboard.press('End');
  await page.keyboard.type('t');
  await expect(bar).toContainText('of 2');
  await expect.poll(async () => (await highlightPasses(page)).length).toBeGreaterThan(0);
});

test('a 500-line block keeps its colours through the deferred catch-up (#276) @code @editing', async ({ app, page }) => {
  const lines = Array.from({ length: 500 }, (_, i) => `if (count > ${i}) { let hoot = 'hoo' + ${i}; } // line ${i}`);
  const typedText = "const added = 'typed'; // added";

  const fence = '```';

  await createFolderFile(page, 'long-code.md', `# Long code\n\nBefore the block.\n\n${fence}ts\n${lines.join('\n')}\n${fence}\n\nAfter the block.\n`);
  // Opening the folder again reads the new file into the tree
  await page.keyboard.press('ControlOrMeta+Shift+O');
  await app.openFile('long-code.md');

  const long = block(app, '// line 0');
  const last = long.locator('.hljs-comment', { hasText: /^\/\/ line 499$/ });

  await expect(last).toHaveCount(1);

  if (app.editorMode === 'split') await app.placeCursorAfter('// line 250');
  else {
    await long.locator('.hljs-comment', { hasText: /^\/\/ line 250$/ }).click();
    await page.keyboard.press('End');
  }

  await countHighlightPasses(page);
  await page.keyboard.press('Enter');
  await page.keyboard.type(typedText);

  await expect(long.locator('.hljs-keyword', { hasText: /^const$/ })).toHaveCount(1);
  await expect(long.locator('.hljs-string', { hasText: /^'typed'$/ })).toHaveCount(1);
  await expect(long.locator('.hljs-comment', { hasText: /^\/\/ added$/ })).toHaveCount(1);
  await expect(long.locator('.hljs-comment')).toHaveCount(501);
  // Positions mapped while typing stayed right: the last line is still a comment
  await expect(last).toHaveCount(1);

  if (app.editorMode !== 'wysiwyg') return;

  const passes = await highlightPasses(page);

  test.info().annotations.push({ type: 'highlight pass ms', description: passes.map((ms) => ms.toFixed(1)).join(', ') });
  // Keystrokes mapped the colours (the deferral engaged) and the catch-up recoloured
  expect(passes.length).toBeGreaterThan(0);
  expect(passes.length).toBeLessThan(typedText.length + 1);

  for (const ms of passes) expect(ms).toBeLessThan(250);
});
