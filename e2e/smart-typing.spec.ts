// Smart typing (#12): brackets close as you type and, when switched on, quotes turn curly in the
// document text, the same in both editors; `:` and a name offer emoji (#286, Markdown mode so far).
// Smart typography (render only) is in typography.spec.ts.
import type { Locator, Page } from '@playwright/test';
import { test, expect, expectNoPreviewInRichText, knownGap, type MarkloomApp } from './fixtures';

const LAST_LINE = 'The last paragraph of notes.';

async function openSettings(page: Page): Promise<Locator> {
  await page.keyboard.press('ControlOrMeta+Comma');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();

  return dialog;
}

async function setOption(page: Page, label: string, on: boolean): Promise<void> {
  const dialog = await openSettings(page);

  await dialog.getByRole('checkbox', { name: label }).setChecked(on);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

/** Starts a new line (Markdown) or paragraph (rich text) after the document's last one */
async function newLine(app: MarkloomApp): Promise<void> {
  await app.placeCursorAfter(LAST_LINE);
  await app.page.keyboard.press('Enter');
}

const emojiList = (page: Page): Locator => page.getByRole('listbox', { name: 'Emoji' });

/** Saves and returns the lines of notes.md as written */
async function savedLines(app: MarkloomApp): Promise<string[]> {
  await app.save();

  return (await app.readFile('notes.md')).split(/\r?\n/);
}

test.beforeEach(async ({ app }) => {
  await app.openFolder();
  await app.openFile('notes.md');
});

test.afterEach(async ({ app }) => {
  await expectNoPreviewInRichText(app);
});

test('an opening bracket gets its closer, and typing the closer steps over it @editing @rich-text', async ({ app, page }) => {
  await newLine(app);
  await page.keyboard.type('(a');
  await expect(app.editingSurface()).toContainText('(a)');

  await page.keyboard.type(')');
  await expect(app.editingSurface()).not.toContainText('(a))');

  const lines = await savedLines(app);

  expect(lines).toContain('(a)');
});

test('Backspace in an empty pair deletes both brackets @editing @rich-text', async ({ app, page }) => {
  await newLine(app);
  await page.keyboard.type('zq(');
  await page.keyboard.press('Backspace');

  const lines = await savedLines(app);

  expect(lines).toContain('zq');
  expect(lines.join('\n')).not.toMatch(/zq[()]/);
});

test('an opening bracket wraps the selection and keeps it selected @editing @rich-text', async ({ app, page }) => {
  await newLine(app);
  await page.keyboard.type('word');
  await expect(app.editingSurface()).toContainText('word');
  // One keystroke for the whole word: four Shift+ArrowLeft presses sometimes left a letter out in rich text
  await page.keyboard.press('Shift+Home');

  await expect(page.getByRole('contentinfo').getByText('1 word, 4 characters selected')).toBeVisible();
  await page.keyboard.type('[');
  // Typing replaces what is still selected: the word, not the brackets
  await page.keyboard.type('X');

  // Rich text escapes a typed bracket
  expect(await savedLines(app)).toContain(app.editorMode === 'split' ? '[X]' : '\\[X]');
});

test('with Close brackets as you type off, brackets are typed alone @editing @rich-text @settings', async ({ app, page }) => {
  await setOption(page, 'Close brackets as you type', false);
  await newLine(app);
  await page.keyboard.type('(a');

  expect(await savedLines(app)).toContain('(a');
});

// Rich text turns the typed Markdown into an image node (#299); Markdown mode shows it in the preview
for (const pairs of [true, false]) {
  test(`typing an image's Markdown shows the image, brackets closing ${pairs ? 'on' : 'off'} (#299) @editing @rich-text @images`, async ({ app, page }) => {
    if (!pairs) await setOption(page, 'Close brackets as you type', false);
    await newLine(app);
    await page.keyboard.type('![Loose](assets/pic.png)');

    const image = app.rendered().getByRole('img', { name: 'Loose', exact: true });

    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0)).toBe(true);

    // The whole line: a closer left behind by bracket closing would follow the image
    expect(await savedLines(app)).toContain('![Loose](assets/pic.png)');
  });
}

test('image Markdown typed inside inline code stays code (#299) @editing @rich-text @images', async ({ app, page }) => {
  await newLine(app);
  await page.keyboard.type('`foobar`');

  // Back to between "foo" and "bar"; in Markdown mode the closing backtick is still text
  const steps = app.editorMode === 'wysiwyg' ? 3 : 4;

  for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('![a](b)');

  await expect(app.rendered().locator('code', { hasText: 'foo![a](b)bar' })).toBeVisible();
  expect(await savedLines(app)).toContain('`foo![a](b)bar`');
});

test('quotes stay straight by default @editing @rich-text', async ({ app, page }) => {
  await newLine(app);
  await page.keyboard.type(`"Hi" it's`);

  expect(await savedLines(app)).toContain(`"Hi" it's`);
});

test('with Curly quotes as you type on, quotes turn curly and Backspace straightens one @editing @rich-text @settings', async ({ app, page }) => {
  await setOption(page, 'Curly quotes as you type', true);
  await newLine(app);
  await page.keyboard.type(`"Hi" it's don'`);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('t');

  expect(await savedLines(app)).toContain(`“Hi” it’s don't`);
});

test('curly quotes skip inline code, math and link destinations @editing @rich-text @settings', async ({ app, page }) => {
  await setOption(page, 'Curly quotes as you type', true);
  await newLine(app);
  await page.keyboard.type("`it's`");

  if (app.editorMode === 'wysiwyg') {
    await expect(app.rendered().locator('code', { hasText: "it's" })).toBeVisible();
    expect(await savedLines(app)).toContain("`it's`");

    return;
  }

  await page.keyboard.type(` $f'$ [a](b "t")`);

  expect(await savedLines(app)).toContain(`\`it's\` $f'$ [a](b "t")`);
});

test('typing :smile then Enter or :tada then Tab inserts the emoji @editing @rich-text', async ({ app, page }) => {
  knownGap(app, 'wysiwyg', 286, 'rich text has no emoji picker yet (slice B)');
  await newLine(app);
  await page.keyboard.type(' :smile');
  await expect(page.getByRole('option', { name: ':smile:' })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type(' :tada');
  await expect(page.getByRole('option', { name: ':tada:' })).toBeVisible();
  await page.keyboard.press('Tab');

  expect(await savedLines(app)).toContain(' 😄 🎉');
});

test('ArrowDown picks the next emoji, and Escape closes the list keeping the text @editing', async ({ app, page }) => {
  test.skip(app.editorMode === 'wysiwyg', 'slice B of #286');
  await newLine(app);
  await page.keyboard.type(' :smile');
  await expect(emojiList(page).getByRole('option').first()).toHaveAccessibleName(':smile:');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.type(' :smile');
  await expect(emojiList(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(emojiList(page)).toBeHidden();

  // :smiley: is the first name after :smile: that starts with it
  expect(await savedLines(app)).toContain(' 😃 :smile');
});

test('no emoji list in code, front matter or math @editing', async ({ app, page }) => {
  test.skip(app.editorMode === 'wysiwyg', 'slice B of #286');
  // Shows the list where it should (and loads it), so the hidden checks below aren't vacuous
  await newLine(app);
  await page.keyboard.type(' :sm');
  await expect(emojiList(page)).toBeVisible();
  await page.keyboard.press('Escape');

  // Longer than CodeMirror's 100 ms wait before it asks for completions after typing
  const settle = () => page.waitForTimeout(300);

  await page.keyboard.press('Enter');
  await page.keyboard.type('`a :sm');
  await settle();
  await expect(emojiList(page)).toBeHidden();

  await app.openFile('front-matter.md');
  await app.placeCursorAfter('title: Front matter fixture');
  await page.keyboard.type(' :sm');
  await settle();
  await expect(emojiList(page)).toBeHidden();

  await app.openFile('math.md');
  await app.placeCursorAfter(String.raw`\int_0^1 x\,dx`);
  await page.keyboard.type(' :sm');
  await settle();
  await expect(emojiList(page)).toBeHidden();
});

test('with Emoji shortcodes off, no list appears @editing @settings', async ({ app, page }) => {
  test.skip(app.editorMode === 'wysiwyg', 'slice B of #286');
  await setOption(page, 'Emoji shortcodes', false);
  await newLine(app);
  await page.keyboard.type(' :smile');
  // Longer than CodeMirror's 100 ms wait before it asks for completions after typing
  await page.waitForTimeout(300);
  await expect(emojiList(page)).toBeHidden();
  await page.keyboard.press('Enter');

  const lines = await savedLines(app);

  // Enter started a new line (indented like this one) rather than picking an emoji
  expect(lines).toContain(' :smile');
  expect(lines[lines.indexOf(' :smile') + 1].trim()).toBe('');
});

test('the typing settings are remembered after a reload @settings', async ({ page }) => {
  await setOption(page, 'Close brackets as you type', false);
  await setOption(page, 'Curly quotes as you type', true);
  await setOption(page, 'Emoji shortcodes', false);
  await page.reload();

  const dialog = await openSettings(page);

  await expect(dialog.getByRole('checkbox', { name: 'Close brackets as you type' })).not.toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Curly quotes as you type' })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Emoji shortcodes' })).not.toBeChecked();
});
