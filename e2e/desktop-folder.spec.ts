// A folder handed to the desktop app (#159): `Markloom.exe <folder>` makes it the open folder, listed
// through the desktop bridge. The bridge is faked here; the main process half has its own harness.
import type { Page } from '@playwright/test';
import { test, expect, expectNoPreviewInRichText } from './fixtures';

const ROOT = 'C:/e2e-desktop';

const OTHER = 'C:/e2e-other';

async function installDesktopBridge(page: Page): Promise<void> {
  await page.addInitScript(
    ([root, other]) => {
      if (window !== window.top) return;

      const folders = new Map([
        [
          root,
          [
            { name: 'sub', isDirectory: true },
            { name: 'a.md', isDirectory: false },
            // Not a document: the renderer's filter must leave it out
            { name: 'pic.png', isDirectory: false },
          ],
        ],
        [`${root}/sub`, [{ name: 'b.md', isDirectory: false }]],
        [other, [{ name: 'c.md', isDirectory: false }]],
      ]);

      const files = new Map<string, { text: string; mtimeMs: number }>([
        [`${root}/a.md`, { text: '# Alpha heading\n\nFirst line\n', mtimeMs: 1 }],
        [`${root}/sub/b.md`, { text: '# Beta heading\n\nOnly here: zebrafinch\n', mtimeMs: 1 }],
        [`${other}/c.md`, { text: '# Gamma heading\n', mtimeMs: 1 }],
      ]);

      const fileAt = (filePath: string) => {
        const file = files.get(filePath);

        if (!file) throw new Error(`No such file: ${filePath}`);

        return file;
      };

      const record = (call: string, target: string) => {
        const calls = JSON.parse(localStorage.getItem('e2e-creates') ?? '[]');
        localStorage.setItem('e2e-creates', JSON.stringify([...calls, { call, path: target }]));
      };

      // Adds a new entry to its folder's listing, as the main process would on disk
      const addEntry = (target: string, isDirectory: boolean) => {
        const slash = target.lastIndexOf('/');
        const entries = folders.get(target.slice(0, slash));
        const name = target.slice(slash + 1);

        if (!entries) throw new Error('Markloom does not have access to that location');

        if (entries.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) return 'exists';

        entries.push({ name, isDirectory });

        if (isDirectory) folders.set(target, []);
        else files.set(target, { text: '', mtimeMs: 1 });

        return 'created';
      };

      const listen = <T,>(name: string, callback: (detail: T) => void) => {
        const listener = (event: Event) => {
          if (event instanceof CustomEvent) callback(event.detail);
        };

        window.addEventListener(name, listener);

        return () => window.removeEventListener(name, listener);
      };

      Object.defineProperty(window, 'markloomDesktop', {
        value: {
          isDesktop: true,
          platform: 'win32',
          takePendingFiles: async () => ({ files: [], folder: root }),
          onOpenFiles: (callback: (files: string[]) => void) => listen('e2e-open-files', callback),
          onOpenFolder: (callback: (folder: string) => void) => listen('e2e-open-folder', callback),
          listFolder: async (dirPath: string) => {
            const entries = folders.get(dirPath);

            if (!entries) throw new Error('Markloom does not have access to that location');

            return entries;
          },
          readFile: async (filePath: string) => {
            const { text, mtimeMs } = fileAt(filePath);

            return { bytes: new TextEncoder().encode(text), mtimeMs };
          },
          statFile: async (filePath: string) => {
            const { text, mtimeMs } = fileAt(filePath);

            return { mtimeMs, size: text.length };
          },
          writeFile: async (filePath: string, data: BlobPart) => {
            const text = await new Blob([data]).text();

            files.set(filePath, { text, mtimeMs: (files.get(filePath)?.mtimeMs ?? 0) + 1 });

            const writes = JSON.parse(localStorage.getItem('e2e-writes') ?? '[]');
            localStorage.setItem('e2e-writes', JSON.stringify([...writes, { path: filePath, text }]));
          },
          createFile: async (filePath: string) => {
            record('createFile', filePath);

            return addEntry(filePath, false);
          },
          createFolder: async (dirPath: string) => {
            record('createFolder', dirPath);

            return addEntry(dirPath, true);
          },
          printToPdf: async () => new Uint8Array(),
          updateWindowPrefs: async () => ({ minimizeToTray: false, closeToTray: false }),
        },
      });
    },
    [ROOT, OTHER] as const
  );
  await page.reload();
}

test.beforeEach(async ({ app: _app, page }) => {
  await installDesktopBridge(page);
  await expect(page.getByRole('heading', { name: 'e2e-desktop', exact: true })).toBeVisible();
});

test.afterEach(async ({ app }) => {
  await expectNoPreviewInRichText(app);
});

test('the folder is listed with its subfolders and documents only @desktop @documents', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'sub', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'a.md', exact: true })).toBeVisible();
  await expect(page.getByText('pic.png')).toHaveCount(0);
});

test('a document opens from the tree and saves back through the bridge @desktop @documents', async ({ app, page }) => {
  await app.openFile('a.md');
  await expect(app.rendered().getByRole('heading', { name: 'Alpha heading' })).toBeVisible();

  await app.placeCursorAfter('First line');
  await page.keyboard.type(' zqx');
  await page.keyboard.press('ControlOrMeta+S');

  await expect
    .poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('e2e-writes') ?? '[]')))
    .toContainEqual({ path: `${ROOT}/a.md`, text: expect.stringContaining('First line zqx') });
});

test('Quick open finds a document in a subfolder @desktop @documents', async ({ app, page }) => {
  await page.keyboard.press('ControlOrMeta+P');
  await expect(page.getByPlaceholder('Search files in e2e-desktop')).toBeVisible();
  await page.keyboard.type('b.md');
  await expect(page.getByRole('option', { name: /b\.md/ })).toBeVisible();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('tablist', { name: 'Open documents' }).getByRole('tab', { name: 'b.md', exact: true })).toBeVisible();
  await expect(app.rendered().getByRole('heading', { name: 'Beta heading' })).toBeVisible();
});

test('Search across files finds a word in a subfolder @desktop @documents', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+Shift+F');
  await page.getByRole('textbox', { name: 'Search in folder' }).fill('zebrafinch');

  await expect(page.getByRole('region', { name: 'Search results' })).toContainText('sub/b.md');
});

test('a folder handed over while running replaces the open one @desktop @documents', async ({ page }) => {
  await page.evaluate((folder) => window.dispatchEvent(new CustomEvent('e2e-open-folder', { detail: folder })), OTHER);

  await expect(page.getByRole('heading', { name: 'e2e-other', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'c.md', exact: true })).toBeVisible();
});

test('the session keeps its documents but not the desktop folder @desktop @documents', async ({ app, page }) => {
  await app.openFile('a.md');

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const settings = JSON.parse(localStorage.getItem('markloom-settings') ?? '{}');

        return settings.state?.lastSession ?? null;
      })
    )
    .toMatchObject({ rootName: null, paths: [`desktop:${ROOT}/a.md`] });
});

function createCalls(page: Page): Promise<{ call: string; path: string }[]> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('e2e-creates') ?? '[]'));
}

test('New file creates a document through the bridge and opens it @desktop @documents', async ({ app, page }) => {
  await page.getByRole('complementary', { name: 'Sidebar' }).getByRole('button', { name: 'New file', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('c');
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click();

  await expect.poll(() => createCalls(page)).toEqual([{ call: 'createFile', path: `${ROOT}/c.md` }]);
  await expect(app.treeItem('c.md')).toBeVisible();
  await expect(app.tab('c.md')).toHaveAttribute('aria-selected', 'true');
});

test('New folder from a folder row creates inside it @desktop @documents', async ({ app, page }) => {
  await app.treeItem('sub').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New folder…' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('more');
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click();

  await expect.poll(() => createCalls(page)).toEqual([{ call: 'createFolder', path: `${ROOT}/sub/more` }]);
  await expect(app.treeItem('sub').locator('xpath=following-sibling::*').getByRole('button', { name: 'more', exact: true })).toBeVisible();
});

test('a desktop row offers no Delete yet, and the Delete key does nothing on it (#285) @desktop @documents', async ({ app, page }) => {
  await app.treeItem('a.md').click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'New file…' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Delete…/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await app.treeItem('a.md').focus();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(app.treeItem('a.md')).toBeVisible();
});
