// Document-level actions shared by the title bar, keyboard shortcuts and empty states.
import { useTabsStore, selectTab, selectTabContent } from '@/features/tabs';
import { useAppStore } from '@/stores/appStore';
import { useFileTreeStore } from '@/features/file-tree/stores/fileTreeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { flushEditorEdits, notify, useUiStore } from '@/stores/uiStore';
import {
  openFileDialog,
  openFolderDialog,
  openRecentFolder,
  saveFileDialog,
  readFile,
  writeFile,
  documentName,
  renameEntry,
  deleteEntry,
  documentKey,
  type DetachedDocuments,
  type EntryKind,
} from '@/features/file-tree/api/fileSystem';
import { forgetHandle } from '@/features/file-tree/api/handleStore';
import { diskAllowsSave, whileSaving } from '@/lib/diskChanges';
import { errorMessage } from '@/lib/utils';

function suggestedFileName(name: string): string {
  return /\.(md|markdown|mdx)$/i.test(name) ? name : `${name}.md`;
}

export function newDocument(): void {
  useTabsStore.getState().createTab(null, '');
}

export async function openFile(): Promise<void> {
  const result = await openFileDialog();

  if (!result) return;

  showDocument(result.path, result.content);
}

/** Opens a document by path in a tab and adds it to Recent files. Says why when it can't; returns whether it opened. */
export async function openPath(path: string): Promise<boolean> {
  try {
    showDocument(path, await readFile(path));

    return true;
  } catch (error) {
    notify({ tone: 'error', title: `Couldn't open ${documentName(path)}`, detail: errorMessage(error) });

    return false;
  }
}

function showDocument(path: string, content: string): void {
  useTabsStore.getState().openDocument(path, content);
  useSettingsStore.getState().addRecentFile({ path, name: documentName(path) });
}

/** The paths of the open documents, which opening a folder may detach from the folder it replaces */
export function openDocumentPaths(): string[] {
  return useTabsStore.getState().tabs.flatMap((t) => (t.path ? [t.path] : []));
}

export async function openFolder(): Promise<void> {
  const folder = await openFolderDialog(openDocumentPaths());

  if (!folder) return;
  showFolder(folder.name, folder.detached);
  addRecentFolder(folder.key, folder.name);
}

/**
 * Puts a folder at the top of Recent folders. The handle of a folder that falls off the list is kept:
 * its key is the folder's identity, which its documents' word goals are stored under (see documentKey).
 */
function addRecentFolder(key: string, name: string): void {
  useSettingsStore.getState().addRecentFolder({ key, name });
}

/**
 * Reopens a folder from Recent folders. Call it straight from a click (no await before it):
 * the browser may need to ask for access again.
 */
export async function reopenFolder(key: string): Promise<void> {
  const result = await openRecentFolder(key, openDocumentPaths());

  if (result.status === 'opened') {
    showFolder(result.name, result.detached);
    addRecentFolder(key, result.name);

    return;
  }

  const name = useSettingsStore.getState().recentFolders.find((f) => f.key === key)?.name ?? 'The folder';

  if (result.status === 'missing') {
    useSettingsStore.getState().removeRecentFolder(key);
    void forgetHandle(key);
    notify({ tone: 'info', title: `${name} is no longer available` });

    return;
  }

  notify({ tone: 'info', title: `Access to ${name} wasn't granted` });
}

/**
 * Shows a just-opened folder in the sidebar. Used by Open Folder and by restoring the last session.
 * Tabs of the folder it replaced move to the paths in `detached`, so they keep their own files (#291);
 * a tab whose file is gone keeps its text, unsaved, with no file.
 */
export function showFolder(name: string, detached: DetachedDocuments = new Map()): void {
  const tabs = useTabsStore.getState();

  for (const tab of tabs.tabs) {
    if (!tab.path || !detached.has(tab.path)) continue;

    const path = detached.get(tab.path);

    if (path) tabs.setTabPath(tab.id, path);
    else tabs.forgetTabFile(tab.id);
  }

  // rootPath is only the folder's name: the new rootId makes even a folder with the same name a new one,
  // which the FileTree reads, dropping whatever reads of the previous folder still return
  useFileTreeStore.getState().openRoot();
  const app = useAppStore.getState();
  app.setRootPath(name);
  app.showSidebarView('files');
}

function isAtOrUnder(path: string, entry: string): boolean {
  return path === entry || path.startsWith(`${entry}/`);
}

/** Runs `run` while every tab in `tabIds` holds its in-place saves (see whileSaving) */
function whileSavingAll<T>(tabIds: readonly string[], run: () => Promise<T>): Promise<T> {
  const [first, ...rest] = tabIds;

  return first === undefined ? run() : whileSaving(first, () => whileSavingAll(rest, run));
}

/**
 * Renames a file or folder of the open folder, and moves the tabs open on it (or under it) to the new path,
 * keeping their text, unsaved edits and undo history. Never overwrites: 'exists' when the name is taken.
 * Throws when a tab that isn't moving already holds the new path, or when the rename fails.
 */
export async function renameDocumentPath(from: string, to: string, kind: EntryKind): Promise<'renamed' | 'exists'> {
  // Held-back rich-text edits reach the store first: a new extension can switch the tab's editor
  flushEditorEdits();
  const { tabs } = useTabsStore.getState();
  const moving = tabs.flatMap((t) => (t.path && isAtOrUnder(t.path, from) ? [t.id] : []));

  // One tab per path: a tab can still point at a file deleted outside the app
  if (tabs.some((t) => t.path && !moving.includes(t.id) && isAtOrUnder(t.path, to))) {
    throw new Error(`${documentName(to)} is open in another tab`);
  }

  // No save lands on the old name mid-rename, and disk checks skip these tabs meanwhile
  return whileSavingAll(moving, async () => {
    const result = await renameEntry(from, to, kind);

    if (result === 'exists') return result;

    const store = useTabsStore.getState();

    for (const tab of store.tabs) {
      if (tab.path && isAtOrUnder(tab.path, from)) store.setTabPath(tab.id, `${to}${tab.path.slice(from.length)}`);
    }

    return result;
  });
}

/**
 * Deletes a file or folder of the open folder for good. Tabs open on it, or under it, stay open with their
 * text, unsaved and without a file. Resolves to how many; throws when the delete fails.
 */
export async function deleteDocumentPath(path: string, kind: EntryKind): Promise<number> {
  // Held-back rich-text edits reach the store first, so forgetTabFile sees the text the tab really holds
  flushEditorEdits();
  const affected = useTabsStore.getState().tabs.flatMap((t) => (t.path && isAtOrUnder(t.path, path) ? [t.id] : []));

  // A save running now finishes first; one queued meanwhile finds its tab without the path and can't recreate the file
  return whileSavingAll(affected, async () => {
    await deleteEntry(path, kind);
    const store = useTabsStore.getState();
    let left = 0;

    for (const tab of store.tabs) {
      if (!tab.path || !isAtOrUnder(tab.path, path)) continue;

      store.forgetTabFile(tab.id);
      left += 1;
    }

    return left;
  });
}

/**
 * Saves one tab. Writes in place when the tab has a file, otherwise asks where to save.
 * Returns false when the user cancelled or the save failed (the user is told why).
 */
export async function saveTab(
  tabId: string,
  options: { saveAs?: boolean; /** Auto-save: no success message, never opens a dialog */ quiet?: boolean } = {}
): Promise<boolean> {
  // First: `tabs` below is a snapshot, so a later write would not be in what we save
  flushEditorEdits();
  const tabs = useTabsStore.getState();
  const tab = selectTab(tabs, tabId);
  // Read once, before any await (and before waiting for an earlier save): text typed meanwhile must stay unsaved
  const content = selectTabContent(tabs, tabId);

  if (!tab) return false;

  if (tab.path && !options.saveAs) {
    const path = tab.path;

    try {
      const written = await whileSaving(tabId, async () => {
        // Another program changed the file (the disk-change dialog asks instead, so it is the message), or the tab moved to another file
        if (!(await diskAllowsSave(tabId, path, content))) return false;

        await writeFile(path, content);
        // The user may have kept typing during the write: only what was written counts as saved
        tabs.markTabSaved(tabId, content);

        return true;
      });

      if (!written) return false;

      if (!options.quiet) notify({ tone: 'success', title: `Saved ${tab.name}` });

      return true;
    } catch (error) {
      notify({
        tone: 'error',
        title: `Couldn't save ${tab.name}`,
        detail: options.quiet
          ? `${errorMessage(error)}. Auto-save will try again after your next change.`
          : `${errorMessage(error)}. Choose a location to save a copy instead.`,
      });

      if (options.quiet) return false;
      // Fall through to "save as" so the work is not stranded
    }
  }

  if (options.quiet) return false;

  try {
    const newPath = await saveFileDialog(content, suggestedFileName(tab.name));

    if (!newPath) return false;
    tabs.setTabPath(tabId, newPath);
    tabs.markTabSaved(tabId, content);

    // Goals are keyed by document key once a document has a path (see WordCountWidget's useGoalKey)
    if (!tab.path) useSettingsStore.getState().moveWordGoal(tabId, documentKey(newPath));
    notify({ tone: 'success', title: `Saved ${documentName(newPath)}` });

    return true;
  } catch (error) {
    notify({
      tone: 'error',
      title: `Couldn't save ${tab.name}`,
      detail: `${errorMessage(error)}. Your changes are still open here; try saving to another folder.`,
    });

    return false;
  }
}

export function saveActiveTab(options?: { saveAs?: boolean }): Promise<boolean> {
  const { activeTabId } = useTabsStore.getState();

  return activeTabId ? saveTab(activeTabId, options) : Promise.resolve(false);
}

/** Closes tabs, asking first when any of them has unsaved changes. */
export function requestCloseTabs(tabIds: string[]): void {
  flushEditorEdits();
  const { tabs, closeTabs } = useTabsStore.getState();
  const hasUnsaved = tabs.some((t) => tabIds.includes(t.id) && t.isDirty);

  if (hasUnsaved) {
    useUiStore.getState().setPendingClose(tabIds);
  } else {
    closeTabs(tabIds);
  }
}

/** Whether any tab has unsaved changes. An edit the editor still holds counts, so it is written first. */
export function hasUnsavedTabs(): boolean {
  flushEditorEdits();

  return useTabsStore.getState().tabs.some((t) => t.isDirty);
}
