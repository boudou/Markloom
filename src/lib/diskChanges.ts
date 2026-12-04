// Notices when another program changes a file that is open in a tab. Every tab is checked when the
// window regains focus or the page shows again, and the active tab every few seconds while the page
// is visible. A tab without unsaved changes is reloaded; one with unsaved changes gets a conflict,
// which DiskChangeDialog asks about. Saving in place checks the file first (diskAllowsSave).
import { create } from 'zustand';
import { useTabsStore, selectTab, selectTabContent } from '@/features/tabs';
import { readFile, readFileVersion } from '@/features/file-tree/api/fileSystem';
import { flushEditorEdits, useUiStore } from '@/stores/uiStore';

export interface DiskConflict {
  /** Kept when a newer disk text replaces the entry; a later conflict on the same tab gets a new one */
  id: number;
  tabId: string;
  /** The file the question is about: the conflict is dropped once the tab points at another */
  path: string;
  diskContent: string;
}

/** Conflicts waiting for an answer, oldest first; one per tab (a newer disk text replaces the entry) */
export const useDiskChanges = create<{ conflicts: DiskConflict[] }>(() => ({ conflicts: [] }));

const POLL_INTERVAL_MS = 2000;

// The last version of each file whose text was compared: an unchanged version is not read again
const knownVersions = new Map<string, string>();

// Tabs with a check in flight: a focus and a poll at once must not reload twice
const checking = new Set<string>();

// The last in-place save queued for each tab (the stored promise never rejects). Saves of one tab run one at a
// time, so each checks the disk against the text the one before it wrote. A tab in here is not checked: a desktop
// write truncates first, so a check mid-write reads half a file.
const saving = new Map<string, Promise<void>>();

let started = false;

let nextConflictId = 1;

function raiseConflict(tabId: string, path: string, diskContent: string): void {
  const { conflicts } = useDiskChanges.getState();
  const index = conflicts.findIndex((c) => c.tabId === tabId);

  if (index === -1) {
    useDiskChanges.setState({ conflicts: [...conflicts, { id: nextConflictId++, tabId, path, diskContent }] });
  } else {
    useDiskChanges.setState({ conflicts: conflicts.map((c, i) => (i === index ? { ...c, path, diskContent } : c)) });
  }
}

/** Whether the tab is still open on the file the conflict is about */
function conflictStands(conflict: DiskConflict): boolean {
  return selectTab(useTabsStore.getState(), conflict.tabId)?.path === conflict.path;
}

function takeConflict(tabId: string): DiskConflict | undefined {
  const { conflicts } = useDiskChanges.getState();
  const conflict = conflicts.find((c) => c.tabId === tabId);

  if (conflict) useDiskChanges.setState({ conflicts: conflicts.filter((c) => c.tabId !== tabId) });

  return conflict;
}

/** Whether the keyboard focus is in the editor showing the active document */
function editorHasFocus(): boolean {
  return !!document.activeElement?.closest('.cm-content, [data-doc-surface] .rt-document');
}

/** Loads the disk text into the tab; the editor remounts, so it takes the focus back if it had it */
function reloadTab(tabId: string, path: string, content: string): void {
  const refocus = useTabsStore.getState().activeTabId === tabId && editorHasFocus();

  useTabsStore.getState().loadFileIntoTab(tabId, path, content);

  if (refocus) useUiStore.getState().requestEditorFocus(tabId);
}

async function checkTab(tabId: string): Promise<void> {
  const path = selectTab(useTabsStore.getState(), tabId)?.path;

  if (!path || checking.has(tabId) || saving.has(tabId)) return;

  checking.add(tabId);

  try {
    let version: string;
    let disk: string;

    try {
      version = await readFileVersion(path);

      if (knownVersions.get(path) === version) return;

      disk = await readFile(path);
    } catch {
      // Unreachable now (deleted, moved, no permission): nothing to compare
      return;
    }

    // A save's check may have asked about this version while this one was reading
    if (knownVersions.get(path) === version) return;

    knownVersions.set(path, version);

    // Decide on fresh state: the user may have typed during the reads, and rich text holds edits back
    if (useTabsStore.getState().activeTabId === tabId) flushEditorEdits();

    const state = useTabsStore.getState();
    const tab = selectTab(state, tabId);

    if (!tab || tab.path !== path || saving.has(tabId) || disk === tab.originalContent) return;

    if (disk === selectTabContent(state, tabId)) {
      // The file now holds exactly the open text
      state.markTabSaved(tabId, disk);

      return;
    }

    if (tab.isDirty) {
      raiseConflict(tabId, path, disk);
    } else {
      reloadTab(tabId, path, disk);
    }
  } finally {
    checking.delete(tabId);
  }
}

function checkAllTabs(): void {
  for (const tab of useTabsStore.getState().tabs) void checkTab(tab.id);
}

/** Start once at app launch. */
export function startDiskChecks(): void {
  if (started) return;
  started = true;

  window.addEventListener('focus', checkAllTabs);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkAllTabs();
  });

  // A closed tab's conflict, or one whose tab now points at another file (Save As, a folder change), has nothing left to ask about
  useTabsStore.subscribe((state, prev) => {
    if (state.tabs === prev.tabs) return;

    const { conflicts } = useDiskChanges.getState();
    const open = conflicts.filter((c) => selectTab(state, c.tabId)?.path === c.path);

    if (open.length !== conflicts.length) useDiskChanges.setState({ conflicts: open });
  });

  window.setInterval(() => {
    const { activeTabId } = useTabsStore.getState();

    if (document.visibilityState === 'visible' && activeTabId) void checkTab(activeTabId);
  }, POLL_INTERVAL_MS);
}

/** Drops the open text and loads the version on disk */
export function reloadFromDisk(tabId: string): void {
  const conflict = takeConflict(tabId);

  if (conflict && conflictStands(conflict)) reloadTab(tabId, conflict.path, conflict.diskContent);
}

/** Keeps the open text, still unsaved; the next save replaces the file without asking */
export function keepMyVersion(tabId: string): void {
  const conflict = takeConflict(tabId);

  if (conflict && conflictStands(conflict)) useTabsStore.getState().markTabSaved(tabId, conflict.diskContent);
}

/** Decides nothing: the tab stays as it is and the next save asks again */
export function dismissDiskConflict(tabId: string): void {
  takeConflict(tabId);
}

export function hasDiskConflict(tabId: string): boolean {
  return useDiskChanges.getState().conflicts.some((c) => c.tabId === tabId);
}

/**
 * False when the tab is no longer on `path`, or (and the conflict raised) when the file's text is neither the tab's
 * saved text nor `content`; true when it can't be read. Reads the tab when called, so run it inside `whileSaving`.
 */
export async function diskAllowsSave(tabId: string, path: string, content: string): Promise<boolean> {
  const tab = selectTab(useTabsStore.getState(), tabId);

  if (!tab || tab.path !== path) return false;

  let version: string;
  let disk: string;

  try {
    version = await readFileVersion(path);
    disk = await readFile(path);
  } catch {
    // Deleted or moved: saving recreates it, as before
    return true;
  }

  if (disk === tab.originalContent || disk === content) return true;

  // This version has been asked about: the poll must not ask again once the dialog is dismissed
  knownVersions.set(path, version);
  raiseConflict(tabId, path, disk);

  return false;
}

/** Runs `run` once the tab's earlier in-place saves have settled, whatever their result; checks of the tab wait until the last queued save settles */
export function whileSaving<T>(tabId: string, run: () => Promise<T>): Promise<T> {
  const result = (saving.get(tabId) ?? Promise.resolve()).then(run);

  const settled = result.then(
    () => undefined,
    () => undefined
  );

  saving.set(tabId, settled);
  void settled.then(() => {
    if (saving.get(tabId) === settled) saving.delete(tabId);
  });

  return result;
}
