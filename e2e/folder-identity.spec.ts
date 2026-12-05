// Folder identity (#302): a word goal belongs to its folder's key, not to the folder's name, so another
// folder with the same name doesn't show it. Goals saved by version 1 under a bare folder path move to the
// one folder they can belong to, and stay readable when that can't be told. Both editors.
import type { Locator, Page } from '@playwright/test';
import { test, expect, expectNoPreviewInRichText, FOLDER_NAME, type MarkloomApp } from './fixtures';

const OTHER_NOTES = '# Other notes\n\nFrom the other folder.\n';

const SEED_KEY = 'folder:seedAAAA';

function statistics(page: Page): Locator {
  return page.getByRole('contentinfo').getByTitle('Document statistics');
}

async function setGoal(page: Page, goal: number): Promise<void> {
  await statistics(page).click();
  await page.getByLabel('Word goal for this document').fill(String(goal));
  await page.getByRole('button', { name: 'Set goal' }).click();
  await page.keyboard.press('Escape');
  await expect(statistics(page)).toContainText(`/ ${goal} words`);
}

/**
 * Makes Open folder pick `name` inside the origin-private folder `parent` (the test folder itself when
 * `parent` is null). A folder other than the test folder gets its own notes.md and other.md.
 */
async function pickFolder(page: Page, parent: string | null, name: string): Promise<void> {
  await page.evaluate(
    async ([parentName, folderName, testFolderName, notes]) => {
      const root = await navigator.storage.getDirectory();
      const container = parentName ? await root.getDirectoryHandle(parentName, { create: true }) : root;
      const folder = await container.getDirectoryHandle(folderName, { create: true });

      if (parentName !== null || folderName !== testFolderName) {
        for (const [file, text] of [['notes.md', notes], ['other.md', notes]]) {
          const writable = await (await folder.getFileHandle(file, { create: true })).createWritable();

          await writable.write(text);
          await writable.close();
        }
      }

      Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, value: async () => folder });
    },
    [parent, name, FOLDER_NAME, OTHER_NOTES] as const
  );
}

/** Opens a folder of the same name as the test folder, which shows other.md, and its notes.md */
async function openSameNameFolder(app: MarkloomApp, page: Page): Promise<void> {
  await pickFolder(page, 'elsewhere', FOLDER_NAME);
  await page.keyboard.press('ControlOrMeta+Shift+O');
  await expect(app.treeItem('other.md')).toBeVisible();
  await app.openFile('notes.md');
  await expect(app.rendered()).toContainText('From the other folder.');
}

/** Opens the test folder again (from another one) and its notes.md */
async function reopenTestFolder(app: MarkloomApp, page: Page): Promise<void> {
  await pickFolder(page, null, FOLDER_NAME);
  await page.keyboard.press('ControlOrMeta+Shift+O');
  await expect(app.treeItem('tables.md')).toBeVisible();
  await app.openFile('notes.md');
  await expect(app.rendered()).not.toContainText('From the other folder.');
}

async function closeActiveTab(page: Page): Promise<void> {
  await page.keyboard.press('Alt+w');
  await expect(page.getByRole('tablist', { name: 'Open documents' }).getByRole('tab', { name: 'notes.md', exact: true })).toHaveCount(0);
}

async function storedGoals(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('markloom-settings') ?? '{}').state?.wordGoals ?? {});
}

/** Remembers the test folder's handle under `key`, as an earlier version did for a recent folder */
async function seedFolderHandle(page: Page, key: string): Promise<void> {
  await page.evaluate(
    async ([folderName, handleKey]) => {
      const handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(folderName);

      const db =await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('markloom-handles', 1);

        request.onupgradeneeded = () => request.result.createObjectStore('handles');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });

      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('handles', 'readwrite');

        transaction.objectStore('handles').put({ handle, savedAt: Date.now() }, handleKey);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      });
      db.close();
    },
    [FOLDER_NAME, key] as const
  );
}

/** Reloads onto a version-1 save holding `recentFolders` and a goal of 7 for the test folder's notes.md */
async function reloadWithVersionOneGoal(app: MarkloomApp, page: Page, recentFolders: readonly { key: string; name: string }[]): Promise<void> {
  // Before the app loads, once per tab: a write while the app runs would be replaced by its own next save
  await page.addInitScript(
    ([folders, folderName]) => {
      if (sessionStorage.getItem('e2e-version-one')) return;

      const state = {
        recentFolders: folders.map((f, i) => ({ ...f, openedAt: i + 1 })),
        wordGoals: { [`${folderName}/notes.md`]: 7 },
      };

      localStorage.setItem('markloom-settings', JSON.stringify({ state, version: 1 }));
      sessionStorage.setItem('e2e-version-one', '1');
    },
    [recentFolders, FOLDER_NAME] as const
  );
  await page.reload();
  await app.openFolder();
  await app.openFile('notes.md');
}

test.afterEach(async ({ app }) => {
  await expectNoPreviewInRichText(app);
});

test('a word goal stays with its folder, not with folders of the same name @documents @settings', async ({ app, page }) => {
  await app.openFolder();
  await app.openFile('notes.md');
  await setGoal(page, 7);
  await closeActiveTab(page);

  await openSameNameFolder(app, page);
  await expect(statistics(page)).not.toContainText('/ 7');
  await closeActiveTab(page);

  await reopenTestFolder(app, page);
  await expect(statistics(page)).toContainText('/ 7 words');
  expect(Object.keys(await storedGoals(page))).toEqual([expect.stringMatching(/^folder:[^/]+\/e2e-folder\/notes\.md$/)]);
});

test('a version-1 goal moves to the one recent folder with its name @documents @settings', async ({ app, page }) => {
  await seedFolderHandle(page, SEED_KEY);
  await reloadWithVersionOneGoal(app, page, [{ key: SEED_KEY, name: FOLDER_NAME }]);

  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('markloom-settings') ?? '{}').version))
    .toBe(2);
  expect(await storedGoals(page)).toEqual({ [`${SEED_KEY}/${FOLDER_NAME}/notes.md`]: 7 });
  await expect(statistics(page)).toContainText('/ 7 words');
  await closeActiveTab(page);

  await openSameNameFolder(app, page);
  await expect(statistics(page)).not.toContainText('/ 7');
});

test('a version-1 goal that two recent folders could own stays readable until set again @documents @settings', async ({ app, page }) => {
  await reloadWithVersionOneGoal(app, page, [
    { key: 'folder:seedAAAA', name: FOLDER_NAME },
    { key: 'folder:seedBBBB', name: FOLDER_NAME },
  ]);

  expect(await storedGoals(page)).toEqual({ [`${FOLDER_NAME}/notes.md`]: 7 });
  await expect(statistics(page)).toContainText('/ 7 words');

  await statistics(page).click();
  await page.getByLabel('Word goal for this document').fill('9');
  await page.getByRole('button', { name: 'Set goal' }).click();
  await page.keyboard.press('Escape');
  await expect(statistics(page)).toContainText('/ 9 words');
  await expect.poll(async () => Object.entries(await storedGoals(page))).toEqual([[expect.stringMatching(/^folder:[^/]+\/e2e-folder\/notes\.md$/), 9]]);
});

test('a folder keeps its goals after it falls off Recent folders @documents @settings', async ({ app, page }) => {
  await app.openFolder();
  await app.openFile('notes.md');
  await setGoal(page, 7);
  await closeActiveTab(page);

  for (let i = 0; i < 8; i++) {
    const name = `other-${i}`;

    await pickFolder(page, null, name);
    await page.keyboard.press('ControlOrMeta+Shift+O');
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }

  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('markloom-settings') ?? '{}').state?.recentFolders?.map((f: { name: string }) => f.name)))
    .not.toContain(FOLDER_NAME);

  await reopenTestFolder(app, page);
  await expect(statistics(page)).toContainText('/ 7 words');
});
