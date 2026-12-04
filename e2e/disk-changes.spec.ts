// Changed on disk: another program rewrites an open file. A clean tab reloads (on focus, or by the
// poll of the active tab); a tab with unsaved changes asks (Reload from disk, Compare, Keep my
// version), and a save never writes over the other program's change without asking. Both editors.
import type { Locator, Page } from '@playwright/test';
import { test, expect, expectNoPreviewInRichText, seedText, FOLDER_NAME, type MarkloomApp } from './fixtures';

const REWRITTEN = seedText('notes.md').replace('Bravo charlie delta.', 'Bravo rewritten elsewhere.');

const TYPED = ' Typed words.';

const TYPED_VERSION = seedText('notes.md').replace('notes.', `notes.${TYPED}`);

function titleBar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Document actions' });
}

function diskDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: '“notes.md” changed on disk' });
}

/** Writes a file of the test folder, as another program would */
async function writeFolderFile(page: Page, path: string, text: string): Promise<void> {
  await page.evaluate(
    async ([folderName, filePath, content]) => {
      const parts = filePath.split('/');
      const fileName = parts.pop() ?? '';
      let directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(folderName);

      for (const part of parts) directory = await directory.getDirectoryHandle(part);

      const writable = await (await directory.getFileHandle(fileName)).createWritable();

      await writable.write(content);
      await writable.close();
    },
    [FOLDER_NAME, path, text] as const
  );
}

async function focusWindow(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

test.beforeEach(async ({ app }) => {
  await app.openFolder();
  await app.openFile('notes.md');
});

test.afterEach(async ({ app }) => {
  await expectNoPreviewInRichText(app);
});

test('a clean tab reloads when the window regains focus @documents @disk-changes', async ({ app, page }) => {
  await writeFolderFile(page, 'notes.md', REWRITTEN);
  await focusWindow(page);

  await expect(app.rendered()).toContainText('Bravo rewritten elsewhere.');
  await expect(titleBar(page).getByText('Edited', { exact: true })).toBeHidden();
  await expect(diskDialog(page)).toBeHidden();
});

test('a clean active tab reloads without a focus event @documents @disk-changes', async ({ app, page }) => {
  await writeFolderFile(page, 'notes.md', REWRITTEN);

  await expect(app.rendered()).toContainText('Bravo rewritten elsewhere.', { timeout: 5000 });
  await expect(titleBar(page).getByText('Edited', { exact: true })).toBeHidden();
});

test('a tab with unsaved changes asks; Compare shows the change, Reload from disk drops the edit @documents @disk-changes', async ({ app, page }) => {
  await app.placeCursorAfter('The last paragraph of notes.');
  await page.keyboard.type(TYPED);
  await expect(titleBar(page).getByText('Edited', { exact: true })).toBeVisible();

  await writeFolderFile(page, 'notes.md', REWRITTEN);
  await focusWindow(page);

  const dialog = diskDialog(page);

  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(dialog.getByText('Bravo rewritten elsewhere.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Hide comparison', exact: true })).toBeVisible();

  await dialog.getByRole('button', { name: 'Reload from disk', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(app.rendered()).toContainText('Bravo rewritten elsewhere.');
  await expect(app.rendered()).not.toContainText('Typed words.');
  await expect(titleBar(page).getByText('Edited', { exact: true })).toBeHidden();
});

test('Keep my version keeps the edit unsaved; the next save replaces the file @documents @disk-changes', async ({ app, page }) => {
  await app.placeCursorAfter('The last paragraph of notes.');
  await page.keyboard.type(TYPED);
  await writeFolderFile(page, 'notes.md', REWRITTEN);
  await focusWindow(page);

  const dialog = diskDialog(page);

  await dialog.getByRole('button', { name: 'Keep my version', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(app.rendered()).toContainText('Typed words.');
  await expect(titleBar(page).getByText('Edited', { exact: true })).toBeVisible();

  await app.save();
  await expect(dialog).toBeHidden();
  expect(await app.readFile('notes.md')).toBe(TYPED_VERSION);
});

test('saving over a file changed on disk asks and writes nothing @documents @disk-changes', async ({ app, page }) => {
  await app.placeCursorAfter('The last paragraph of notes.');
  await page.keyboard.type(TYPED);
  await writeFolderFile(page, 'notes.md', REWRITTEN);
  await page.keyboard.press('ControlOrMeta+s');

  const dialog = diskDialog(page);

  await expect(dialog).toBeVisible();
  expect(await app.readFile('notes.md')).toBe(REWRITTEN);

  // Escape decides nothing: the edit stays unsaved, and the next save asks again
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // The poll of the active tab must not ask again about the change the save already asked about
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 2500)));
  await expect(dialog).toBeHidden();
  await expect(titleBar(page).getByText('Edited', { exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(dialog).toBeVisible();
  expect(await app.readFile('notes.md')).toBe(REWRITTEN);
});

const OTHER_NOTES = '# Other notes\n\nFrom the other folder.\n';

/** Makes Open folder pick a second folder that has the test folder's name, with its own notes.md and other.md */
async function pickSameNameFolder(page: Page): Promise<void> {
  await page.evaluate(
    async ([folderName, notes]) => {
      const parent = await (await navigator.storage.getDirectory()).getDirectoryHandle('elsewhere', { create: true });
      const folder = await parent.getDirectoryHandle(folderName, { create: true });

      for (const [name, text] of [['notes.md', notes], ['other.md', notes]]) {
        const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();

        await writable.write(text);
        await writable.close();
      }

      Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, value: async () => folder });
    },
    [FOLDER_NAME, OTHER_NOTES] as const
  );
}

test('a tab stays on its own file when another folder with the same name opens (#291) @documents @disk-changes', async ({ app, page }) => {
  await pickSameNameFolder(page);
  await page.keyboard.press('ControlOrMeta+Shift+O');
  await expect(app.treeItem('other.md')).toBeVisible();

  // Longer than the poll of the active tab, then a focus check of every tab
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 2500)));
  await focusWindow(page);
  await expect(app.rendered()).toContainText('Bravo charlie delta.');
  await expect(app.rendered()).not.toContainText('From the other folder.');

  await app.placeCursorAfter('The last paragraph of notes.');
  await page.keyboard.type(TYPED);
  await app.save();
  expect(await app.readFile('notes.md')).toBe(TYPED_VERSION);
  expect(await page.evaluate(async (folderName) => {
    const parent = await (await navigator.storage.getDirectory()).getDirectoryHandle('elsewhere');
    const file = await (await (await parent.getDirectoryHandle(folderName)).getFileHandle('notes.md')).getFile();

    return file.text();
  }, FOLDER_NAME)).toBe(OTHER_NOTES);

  // The next launch reopens the tab on the same file, beside the folder now open
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('markloom-settings') ?? '{}').state?.lastSession?.paths ?? []))
    .toEqual([expect.stringMatching(/^file:\/\/.+\/notes\.md$/)]);
  await page.reload();
  await expect(app.tab('notes.md')).toHaveAttribute('aria-selected', 'true');
  await expect(app.rendered()).toContainText('Typed words.');
  await expect(app.treeItem('other.md')).toBeVisible();
});

/** Turns auto-save on with a 1-second interval and reloads; the session reopens notes.md */
async function reloadWithAutoSave(app: MarkloomApp, page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('markloom-settings') ?? '{}').state?.lastSession?.paths ?? []))
    .toEqual([expect.stringMatching(/notes\.md$/)]);

  // Before the app loads, once per tab: a write while the app runs would be replaced by its own next save
  await page.addInitScript(() => {
    if (sessionStorage.getItem('e2e-auto-save')) return;

    const stored = JSON.parse(localStorage.getItem('markloom-settings') ?? '{}');

    stored.state = { ...stored.state, autoSave: true, autoSaveInterval: 1 };
    localStorage.setItem('markloom-settings', JSON.stringify({ ...stored, version: stored.version ?? 1 }));
    sessionStorage.setItem('e2e-auto-save', '1');
  });
  await page.reload();
  await expect(app.tab('notes.md')).toHaveAttribute('aria-selected', 'true');
  await expect(app.rendered()).toContainText('The last paragraph of notes.');
}

/**
 * Holds the next file write until `e2e-release-close` fires (in the browser a write shows only once it
 * closes); every file read started while it is held waits for it, as a read racing a write would see it.
 * The html element gets `data-e2e-close-held` once a write is held.
 */
async function holdNextWrite(page: Page): Promise<void> {
  await page.evaluate(() => {
    const close = FileSystemWritableFileStream.prototype.close;
    const getFile = FileSystemFileHandle.prototype.getFile;
    const released = new Promise<void>((resolve) => window.addEventListener('e2e-release-close', () => resolve(), { once: true }));
    let held: Promise<void> | null = null;

    FileSystemWritableFileStream.prototype.close = function () {
      if (held) return close.call(this);

      held = released.then(() => close.call(this));
      document.documentElement.setAttribute('data-e2e-close-held', '');

      return held;
    };

    FileSystemFileHandle.prototype.getFile = function () {
      if (!held) return getFile.call(this);

      return held.then(
        () => getFile.call(this),
        () => getFile.call(this)
      );
    };
  });
}

test('an auto-save racing Ctrl+S is not taken for a change on disk (#290) @documents @disk-changes', async ({ app, page }) => {
  await reloadWithAutoSave(app, page);
  await holdNextWrite(page);

  await app.placeCursorAfter('The last paragraph of notes.');
  await page.keyboard.type(' First words.');
  // Auto-save is writing the first words
  await expect(page.locator('html[data-e2e-close-held]')).toHaveCount(1, { timeout: 5000 });

  await page.keyboard.type(' More words.');
  await page.keyboard.press('ControlOrMeta+s');
  await page.evaluate(() => window.dispatchEvent(new Event('e2e-release-close')));

  await expect(titleBar(page).getByText('Saved', { exact: true })).toBeVisible();
  await expect(diskDialog(page)).toBeHidden();
  await expect
    .poll(() => app.readFile('notes.md'))
    .toBe(seedText('notes.md').replace('notes.', 'notes. First words. More words.'));
  await expect(diskDialog(page)).toBeHidden();
});

test('Save As while a change on disk waits drops the question (#290) @documents @disk-changes', async ({ app, page }) => {
  // The save picker answers once the test lets it
  await page.evaluate(() => {
    const released = new Promise<void>((resolve) => window.addEventListener('e2e-release-picker', () => resolve(), { once: true }));

    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => {
        await released;

        return (await navigator.storage.getDirectory()).getFileHandle('saved-elsewhere.md', { create: true });
      },
    });
  });

  await app.placeCursorAfter('The last paragraph of notes.');
  await page.keyboard.type(TYPED);
  await page.keyboard.press('ControlOrMeta+Shift+s');
  await writeFolderFile(page, 'notes.md', REWRITTEN);
  await focusWindow(page);
  await expect(diskDialog(page)).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new Event('e2e-release-picker')));

  // The question was about notes.md, which the tab no longer edits
  await expect(page.getByRole('dialog', { name: /changed on disk/ })).toBeHidden();
  await expect(app.tab('saved-elsewhere.md')).toBeVisible();
  await expect(app.rendered()).toContainText('Typed words.');
  expect(await page.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle('saved-elsewhere.md')).getFile()).text())).toBe(TYPED_VERSION);
  expect(await app.readFile('notes.md')).toBe(REWRITTEN);
});

test('a second change on disk asks again without the comparison (#290) @documents @disk-changes', async ({ app, page }) => {
  await app.placeCursorAfter('The last paragraph of notes.');
  await page.keyboard.type(TYPED);
  await writeFolderFile(page, 'notes.md', REWRITTEN);
  await focusWindow(page);

  const dialog = diskDialog(page);

  await dialog.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Hide comparison', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // A different length: the check sees a new version of the file
  await writeFolderFile(page, 'notes.md', `${REWRITTEN}\nAnother change.\n`);
  await focusWindow(page);

  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Compare', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Hide comparison', exact: true })).toBeHidden();
  await expect(dialog.getByText('Another change.')).toBeHidden();
});

test('the app’s own save is not taken for a change on disk @documents @disk-changes', async ({ app, page }) => {
  await app.placeCursorAfter('The last paragraph of notes.');
  await page.keyboard.type(TYPED);
  await app.save();
  await focusWindow(page);
  // Longer than the poll of the active tab
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 2500)));

  await expect(diskDialog(page)).toBeHidden();
  await expect(app.rendered()).toContainText('The last paragraph of notes. Typed words.');
  await expect(titleBar(page).getByText('Saved', { exact: true })).toBeVisible();
});
