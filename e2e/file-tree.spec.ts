// File tree actions (#15): New file and New folder from the Files header and a row's context menu, Rename,
// Delete and drag to move, on the test folder in the origin-private file system. The desktop half is in desktop-folder.spec.ts.
import type { Locator, Page } from '@playwright/test';
import { test, expect, expectNoPreviewInRichText, seedText } from './fixtures';

function filesHeader(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Sidebar' });
}

function nameDialog(page: Page): Locator {
  return page.getByRole('dialog');
}

/** Fills the name dialog and presses Create */
async function createNamed(page: Page, name: string): Promise<void> {
  await nameDialog(page).getByRole('textbox', { name: 'Name' }).fill(name);
  await nameDialog(page).getByRole('button', { name: 'Create', exact: true }).click();
}

test.beforeEach(async ({ app }) => {
  await app.openFolder();
});

test.afterEach(async ({ app }) => {
  await expectNoPreviewInRichText(app);
});

test('New file creates an empty document, opens it and saves into it @documents', async ({ app, page }) => {
  await filesHeader(page).getByRole('button', { name: 'New file', exact: true }).click();
  await expect(nameDialog(page)).toContainText('In e2e-folder');
  await nameDialog(page).getByRole('textbox', { name: 'Name' }).fill('plan');
  await expect(nameDialog(page)).toContainText('Creates plan.md');
  await nameDialog(page).getByRole('button', { name: 'Create', exact: true }).click();

  await expect(nameDialog(page)).toBeHidden();
  await expect(app.tab('plan.md')).toHaveAttribute('aria-selected', 'true');
  await expect(app.treeItem('plan.md')).toBeVisible();
  expect(await app.readFile('plan.md')).toBe('');

  // Focus, not a click: the blank page's start-screen hints lie over an empty document
  await app.editingSurface().focus();
  await page.keyboard.type('Hello');
  await app.save();
  expect(await app.readFile('plan.md')).toContain('Hello');
});

test('the context menu creates a folder inside a folder, and a file inside that @documents', async ({ app, page }) => {
  await app.treeItem('assets').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New folder…' }).click();
  await expect(nameDialog(page)).toContainText('In assets');
  await createNamed(page, 'drafts');

  await expect(nameDialog(page)).toBeHidden();
  await expect(app.treeItem('drafts')).toBeVisible();
  // Inside assets: indented below it
  await expect(app.treeItem('assets').locator('xpath=following-sibling::*').getByRole('button', { name: 'drafts' })).toBeVisible();

  await app.treeItem('drafts').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New file…' }).click();
  await createNamed(page, 'inside.md');

  await expect(app.tab('inside.md')).toHaveAttribute('aria-selected', 'true');
  await expect(app.treeItem('inside.md')).toBeVisible();
  expect(await app.readFile('assets/drafts/inside.md')).toBe('');
});

test('releasing the right button over a menu item chooses nothing @documents', async ({ app, page }) => {
  // Linux and macOS open the menu on the press, so the release can land on an item that the
  // menu shifted under the pointer to fit the window. Only the release is replayed here.
  await app.treeItem('notes.md').click({ button: 'right' });
  const item = page.getByRole('menuitem', { name: 'Rename…' });
  const box = await item.boundingBox();

  if (!box) throw new Error('the Rename item has no box');

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.up({ button: 'right' });
  await expect(nameDialog(page)).toBeHidden();
  await expect(item).toBeVisible();

  // A left click still chooses
  await item.click();
  await expect(nameDialog(page)).toContainText('Rename file');
});

test('a file row creates beside the file @documents', async ({ app, page }) => {
  await app.treeItem('notes.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New file…' }).click();
  await expect(nameDialog(page)).toContainText('In e2e-folder');
  await createNamed(page, 'beside');

  await expect(app.tab('beside.md')).toBeVisible();
  expect(await app.readFile('beside.md')).toBe('');
});

test('an existing name is refused and the file is left as it was @documents', async ({ app, page }) => {
  await filesHeader(page).getByRole('button', { name: 'New file', exact: true }).click();
  await createNamed(page, 'notes');

  await expect(nameDialog(page).getByRole('alert')).toHaveText('notes.md already exists in e2e-folder');
  expect(await app.readFile('notes.md')).toBe(seedText('notes.md'));

  // A folder's name is taken too
  await nameDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await filesHeader(page).getByRole('button', { name: 'New folder', exact: true }).click();
  await createNamed(page, 'assets');
  await expect(nameDialog(page).getByRole('alert')).toHaveText('assets already exists in e2e-folder');
});

test('a name with a slash cannot be created @documents', async ({ page }) => {
  await filesHeader(page).getByRole('button', { name: 'New file', exact: true }).click();
  await nameDialog(page).getByRole('textbox', { name: 'Name' }).fill('a/b');

  await expect(nameDialog(page).getByRole('alert')).toHaveText("A name can't contain / or \\");
  await expect(nameDialog(page).getByRole('button', { name: 'Create', exact: true })).toBeDisabled();
});

test('a right-click on the empty space below the rows creates at the top level (#282) @documents', async ({ app, page }) => {
  // Tall enough that the rows end above the panel's bottom
  await page.setViewportSize({ width: 1280, height: 1600 });
  const panel = page.getByRole('complementary', { name: 'Sidebar' }).getByRole('tabpanel');
  const box = await panel.boundingBox();

  if (!box) throw new Error('The Files panel has no box');

  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 12, { button: 'right' });
  await page.getByRole('menuitem', { name: 'New file…' }).click();
  await expect(nameDialog(page)).toContainText('In e2e-folder');
  await createNamed(page, 'top');

  await expect(app.tab('top.md')).toHaveAttribute('aria-selected', 'true');
  expect(await app.readFile('top.md')).toBe('');
});

test("a right-click on an empty folder's note creates inside that folder (#282) @documents", async ({ app, page }) => {
  await filesHeader(page).getByRole('button', { name: 'New folder', exact: true }).click();
  await createNamed(page, 'drafts');
  await expect(nameDialog(page)).toBeHidden();
  await app.treeItem('drafts').click();

  const note = app.treeItem('drafts').locator('xpath=..').getByText('Empty folder');

  await expect(note).toBeVisible();
  await note.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New file…' }).click();
  await expect(nameDialog(page)).toContainText('In drafts');
  await createNamed(page, 'x');

  await expect(app.tab('x.md')).toHaveAttribute('aria-selected', 'true');
  expect(await app.readFile('drafts/x.md')).toBe('');
});

/** Fills the name dialog and presses Rename */
async function renameTo(page: Page, name: string): Promise<void> {
  await nameDialog(page).getByRole('textbox', { name: 'Name' }).fill(name);
  await nameDialog(page).getByRole('button', { name: 'Rename', exact: true }).click();
}

function renameItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: /^Rename…/ });
}

test('Rename from the context menu moves the open tab, and saving writes the new file (#283) @documents', async ({ app, page }) => {
  await app.openFile('notes.md');
  await app.treeItem('notes.md').click({ button: 'right' });
  await renameItem(page).click();
  await expect(nameDialog(page)).toContainText('Rename file');
  await expect(nameDialog(page).getByRole('textbox', { name: 'Name' })).toHaveValue('notes.md');
  await renameTo(page, 'renamed');

  await expect(nameDialog(page)).toBeHidden();
  await expect(app.tab('renamed.md')).toHaveAttribute('aria-selected', 'true');
  await expect(app.tab('notes.md')).toHaveCount(0);
  await expect(app.treeItem('renamed.md')).toBeVisible();
  await expect(app.treeItem('notes.md')).toHaveCount(0);
  expect(await app.readFile('renamed.md')).toBe(seedText('notes.md'));
  await expect(app.readFile('notes.md')).rejects.toThrow();

  await app.placeCursorAfter('Notes');
  await page.keyboard.type('Hello');
  await app.save();
  expect(await app.readFile('renamed.md')).toContain('Hello');
  await expect(app.readFile('notes.md')).rejects.toThrow();
});

test('F2 on a row renames it, and a taken name is refused without overwriting (#283) @documents', async ({ app, page }) => {
  await app.treeItem('notes.md').focus();
  await page.keyboard.press('F2');
  await expect(nameDialog(page)).toContainText('Rename file');
  // The name is selected without its extension
  await page.keyboard.type('fixture');
  await expect(nameDialog(page).getByRole('textbox', { name: 'Name' })).toHaveValue('fixture.md');
  await nameDialog(page).getByRole('button', { name: 'Rename', exact: true }).click();

  await expect(nameDialog(page).getByRole('alert')).toHaveText('fixture.md already exists in e2e-folder');
  expect(await app.readFile('notes.md')).toBe(seedText('notes.md'));
  expect(await app.readFile('fixture.md')).toBe(seedText('fixture.md'));
});

test('a case-only rename and a kept extension (#283) @documents', async ({ app, page }) => {
  await app.openFile('notes.md');
  await app.treeItem('notes.md').click({ button: 'right' });
  await renameItem(page).click();
  await renameTo(page, 'Notes.md');

  await expect(nameDialog(page)).toBeHidden();
  await expect(app.tab('Notes.md')).toHaveAttribute('aria-selected', 'true');
  expect(await app.readFile('Notes.md')).toBe(seedText('notes.md'));

  await app.treeItem('flow.mmd').click({ button: 'right' });
  await renameItem(page).click();
  await nameDialog(page).getByRole('textbox', { name: 'Name' }).fill('chart');
  await expect(nameDialog(page)).toContainText('Renames to chart.mmd');
  await nameDialog(page).getByRole('button', { name: 'Rename', exact: true }).click();

  await expect(app.treeItem('chart.mmd')).toBeVisible();
  expect(await app.readFile('chart.mmd')).toBe(seedText('flow.mmd'));
});

test("a renamed document's relative images still show (#283) @documents", async ({ app, page }) => {
  await app.openFile('fixture.md');
  await app.treeItem('fixture.md').click({ button: 'right' });
  await renameItem(page).click();
  await renameTo(page, 'parity');

  await expect(app.tab('parity.md')).toHaveAttribute('aria-selected', 'true');
  const image = app.rendered().getByRole('img', { name: 'Relative image', exact: true });

  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
});

test('a folder row offers Rename disabled, with the reason (#283) @documents', async ({ app, page }) => {
  await app.treeItem('assets').click({ button: 'right' });

  await expect(renameItem(page)).toBeDisabled();
  await expect(renameItem(page)).toContainText("Folders can't be renamed in a folder opened this way");
});

test("without FileSystemFileHandle.move, a file's Rename is disabled with the reason (#283) @documents", async ({ app, page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(FileSystemFileHandle.prototype, 'move');
  });
  await page.reload();
  await app.openFolder();

  await app.treeItem('notes.md').click({ button: 'right' });
  await expect(renameItem(page)).toBeDisabled();
  await expect(renameItem(page)).toContainText("This browser can't rename files");
});

test('a rename keeps unsaved edits and the undo history (#283) @documents', async ({ app, page }) => {
  await app.openFile('notes.md');
  await app.placeCursorAfter('Notes');
  await page.keyboard.type(' draft');
  await app.treeItem('notes.md').click({ button: 'right' });
  await renameItem(page).click();
  await renameTo(page, 'kept');

  await expect(app.tab('kept.md')).toHaveAccessibleName('kept.md (unsaved changes)');
  await expect(app.editingSurface()).toContainText('Notes draft');
  expect(await app.readFile('kept.md')).toBe(seedText('notes.md'));

  await app.placeCursorAfter('Notes draft');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(app.editingSurface()).not.toContainText('draft');
});

function deleteItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: /^Delete…/ });
}

test('Delete asks first, and an open tab of the file stays open, unsaved (#285) @documents', async ({ app, page }) => {
  await app.openFile('notes.md');
  await app.placeCursorAfter('Notes');
  await page.keyboard.type(' draft');

  await app.treeItem('notes.md').click({ button: 'right' });
  await deleteItem(page).click();
  await expect(nameDialog(page)).toContainText('Delete “notes.md”?');
  await expect(nameDialog(page)).toContainText("can't be undone");
  // Cancel has the focus, so Enter by reflex deletes nothing
  await expect(nameDialog(page).getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await nameDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();

  await expect(nameDialog(page)).toBeHidden();
  expect(await app.readFile('notes.md')).toBe(seedText('notes.md'));

  await app.treeItem('notes.md').click({ button: 'right' });
  await deleteItem(page).click();
  await nameDialog(page).getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(nameDialog(page)).toBeHidden();
  await expect(app.treeItem('notes.md')).toHaveCount(0);
  await expect(app.readFile('notes.md')).rejects.toThrow();
  await expect(app.tab('notes.md')).toHaveAccessibleName('notes.md (unsaved changes)');
  await expect(app.editingSurface()).toContainText('Notes draft');
  await expect(page.getByText('Deleted notes.md')).toBeVisible();

  // A disk check or auto-save afterwards doesn't bring the file back
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(app.readFile('notes.md')).rejects.toThrow();

  // The editor didn't remount: the undo history survives
  await app.placeCursorAfter('Notes draft');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(app.editingSurface()).not.toContainText('draft');
});

test('the Delete key deletes a folder with everything in it (#285) @documents', async ({ app, page }) => {
  await app.treeItem('assets').focus();
  await page.keyboard.press('Delete');
  await expect(nameDialog(page)).toContainText('Delete the folder “assets”?');
  await expect(nameDialog(page)).toContainText("files the file tree doesn't show");
  await nameDialog(page).getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(nameDialog(page)).toBeHidden();
  await expect(app.treeItem('assets')).toHaveCount(0);
  await expect(app.readFile('assets/pic.png')).rejects.toThrow();
});

test('a deleted folder can be created again and filled (#285) @documents', async ({ app, page }) => {
  await filesHeader(page).getByRole('button', { name: 'New folder', exact: true }).click();
  await createNamed(page, 'drafts');
  await expect(nameDialog(page)).toBeHidden();

  await app.treeItem('drafts').click({ button: 'right' });
  await deleteItem(page).click();
  await nameDialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(app.treeItem('drafts')).toHaveCount(0);

  await filesHeader(page).getByRole('button', { name: 'New folder', exact: true }).click();
  await createNamed(page, 'drafts');
  await expect(nameDialog(page)).toBeHidden();
  await app.treeItem('drafts').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New file…' }).click();
  await createNamed(page, 'x');

  await expect(app.tab('x.md')).toHaveAttribute('aria-selected', 'true');
  expect(await app.readFile('drafts/x.md')).toBe('');
});

test('dragging an open file onto a folder moves it, its tab follows, and saving writes the new file (#284) @documents', async ({ app, page }) => {
  await app.openFile('notes.md');
  await app.treeItem('notes.md').dragTo(app.treeItem('assets'));

  await expect(page.getByText('Moved notes.md to assets')).toBeVisible();
  await expect(app.tab('notes.md')).toHaveAttribute('aria-selected', 'true');
  // Inside assets: indented below it
  await expect(app.treeItem('assets').locator('xpath=following-sibling::*').getByRole('button', { name: 'notes.md' })).toBeVisible();
  expect(await app.readFile('assets/notes.md')).toBe(seedText('notes.md'));
  await expect(app.readFile('notes.md')).rejects.toThrow();

  await app.placeCursorAfter('Notes');
  await page.keyboard.type('Hello');
  await app.save();
  expect(await app.readFile('assets/notes.md')).toContain('Hello');

  // A file row stands for its folder: dropped on a top-level file, it moves back to the top level
  await app.treeItem('notes.md').dragTo(app.treeItem('fixture.md'));
  await expect(page.getByText('Moved notes.md to e2e-folder')).toBeVisible();
  await expect.poll(() => app.readFile('notes.md')).toContain('Hello');
  await expect(app.readFile('assets/notes.md')).rejects.toThrow();
});

test('a move keeps unsaved edits and the undo history (#284) @documents', async ({ app, page }) => {
  await app.openFile('notes.md');
  await app.placeCursorAfter('Notes');
  await page.keyboard.type(' draft');
  await app.treeItem('notes.md').dragTo(app.treeItem('assets'));

  await expect(page.getByText('Moved notes.md to assets')).toBeVisible();
  await expect(app.tab('notes.md')).toHaveAccessibleName('notes.md (unsaved changes)');
  await expect(app.editingSurface()).toContainText('Notes draft');
  expect(await app.readFile('assets/notes.md')).toBe(seedText('notes.md'));

  await app.placeCursorAfter('Notes draft');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(app.editingSurface()).not.toContainText('draft');
});

test('a move onto a taken name, ignoring case, is refused without overwriting (#284) @documents', async ({ app, page }) => {
  await app.treeItem('assets').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New file…' }).click();
  await createNamed(page, 'Notes.md');
  await expect(nameDialog(page)).toBeHidden();
  await expect(app.treeItem('Notes.md')).toBeVisible();

  // The tree may still be settling after the new file, which can swallow the first drag. A
  // refused move changes nothing, so dragging again is safe.
  await expect(async () => {
    await app.treeItem('notes.md').dragTo(app.treeItem('assets'));
    await expect(page.getByText('notes.md already exists in assets')).toBeVisible({ timeout: 1000 });
  }).toPass();
  expect(await app.readFile('notes.md')).toBe(seedText('notes.md'));
  expect(await app.readFile('assets/Notes.md')).toBe('');
});

test("a drag highlights the folder it would move into, and the file's own folder is refused (#284) @documents", async ({ app, page }) => {
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' });

  // The first move starts the drag; the next ones are its dragover events
  await app.treeItem('notes.md').hover();
  await page.mouse.down();
  await app.treeItem('assets').hover();
  await app.treeItem('assets').hover({ position: { x: 20, y: 5 } });
  await expect(app.treeItem('assets')).toHaveAttribute('data-drop-target', '');

  await app.treeItem('fixture.md').hover();
  await app.treeItem('fixture.md').hover({ position: { x: 20, y: 5 } });
  await expect(sidebar.locator('[data-drop-target]')).toHaveCount(0);
  await page.mouse.up();

  expect(await app.readFile('notes.md')).toBe(seedText('notes.md'));
  await expect(page.getByText(/^Moved /)).toHaveCount(0);
});

test('folder rows, and file rows without FileSystemFileHandle.move, are not draggable (#284) @documents', async ({ app, page }) => {
  await expect(app.treeItem('assets')).toHaveAttribute('draggable', 'false');
  await expect(app.treeItem('notes.md')).toHaveAttribute('draggable', 'true');

  await page.addInitScript(() => {
    Reflect.deleteProperty(FileSystemFileHandle.prototype, 'move');
  });
  await page.reload();
  await app.openFolder();

  await expect(app.treeItem('notes.md')).toHaveAttribute('draggable', 'false');
});

test('a row dropped on the editor inserts nothing and moves nothing (#284) @documents', async ({ app }) => {
  await app.openFile('fixture.md');
  await app.treeItem('notes.md').dragTo(app.editingSurface());

  await expect(app.tab('fixture.md')).toHaveAccessibleName('fixture.md');
  await expect(app.editingSurface()).not.toContainText('notes.md');
  expect(await app.readFile('notes.md')).toBe(seedText('notes.md'));
});
