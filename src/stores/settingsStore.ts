import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import type { Orientation, PageSize } from '@/features/export/pipeline/pageGeometry';
import { tiedDocumentKey } from '@/features/file-tree/api/fileSystem';

export interface RecentFile {
  path: string;
  name: string;
  accessedAt: number;
}

/** A folder opened before; its directory handle lives in IndexedDB under `key` */
export interface RecentFolder {
  key: string;
  name: string;
  openedAt: number;
}

export interface LastSession {
  /** Name of the folder that was open (its handle lives in IndexedDB) */
  rootName: string | null;
  /** Paths of the documents that were open, in tab order */
  paths: string[];
  activePath: string | null;
}

export interface EditorSettings {
  wordWrap: boolean;
  lineNumbers: boolean;
}

/** How wide the rich-text page and the Markdown preview may grow */
export type PageWidth = 'readable' | 'wide' | 'full';

/** Cycle order of the toolbar button and order of the palette commands */
export const PAGE_WIDTHS: readonly { value: PageWidth; label: string }[] = [
  { value: 'readable', label: 'Readable' },
  { value: 'wide', label: 'Wide' },
  { value: 'full', label: 'Full' },
];

/** The visitor's answer to the web version's usage statistics bar */
export type AnalyticsConsent = 'unset' | 'granted' | 'denied';

/** Colour theme: 'system' follows the operating system */
export type Appearance = 'system' | 'light' | 'dark';

/** Order of the Settings select and cycle order of the palette command */
export const APPEARANCES: readonly { value: Appearance; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** Auto-save delays offered in Settings, in seconds */
export const AUTO_SAVE_INTERVALS: readonly number[] = [10, 30, 60, 300];

/** Versions kept per file in version history, offered in Settings */
export const HISTORY_LIMITS: readonly number[] = [10, 25, 50, 100];

export const DEFAULT_HISTORY_LIMIT = 50;

/** "10 seconds", "1 minute", "5 minutes": whole minutes read as minutes */
export function formatInterval(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) {
    const minutes = seconds / 60;

    return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  }

  return seconds === 1 ? '1 second' : `${seconds} seconds`;
}

interface SettingsState {
  // Editor settings
  editor: EditorSettings;

  // Auto-save
  autoSave: boolean;
  autoSaveInterval: number; // seconds

  // Sync scroll
  syncScroll: boolean;

  // Share of the split view given to the source pane, in percent
  splitRatio: number;

  // Width of the rich-text page and the preview column
  pageWidth: PageWidth;

  // What was open last time, so it can be offered again on launch
  lastSession: LastSession | null;

  // Recent files
  recentFiles: RecentFile[];

  // Recent folders, newest first
  recentFolders: RecentFolder[];

  /**
   * Word-count goals, keyed by documentKey (or tab id for unsaved documents). A bare folder path
   * ("notes/plan.md") is a goal from version 1 that couldn't be tied to one folder (see migrateSettings).
   */
  wordGoals: Record<string, number>;

  /** Versions kept per file in version history */
  historyLimit: number;

  /** App version whose What's new was last shown or recorded; null until the first launch records it */
  lastSeenVersion: string | null;

  /** When the last successful update check finished (ms since epoch); null until one has */
  lastUpdateCheckAt: number | null;

  /** Paper of Image and PDF export */
  exportPageSize: PageSize;

  exportOrientation: Orientation;

  /** Curly quotes, dashes and © in the preview and exports; off renders text as typed */
  smartTypography: boolean;

  /** Typing (, [ or { also inserts the closer, in both editors */
  autoPairs: boolean;

  /** Typing " or ' writes curly quotes into the document text (unlike smartTypography, which only renders them) */
  curlyQuotes: boolean;

  /** Typing : and a name offers matching emoji (Markdown editor; rich text in a later slice of #286) */
  emojiShortcodes: boolean;

  /** Usage statistics on the web version (#210): 'unset' until the visitor answers the consent bar */
  analyticsConsent: AnalyticsConsent;

  /** Colour theme; public/appearance.js applies it before first paint */
  appearance: Appearance;

  // Actions
  setAutoSave: (enabled: boolean, interval?: number) => void;
  setAutoSaveInterval: (seconds: number) => void;
  setWordWrap: (on: boolean) => void;
  setLineNumbers: (on: boolean) => void;
  setSyncScroll: (enabled: boolean) => void;
  setSplitRatio: (ratio: number) => void;
  setPageWidth: (width: PageWidth) => void;
  setLastSession: (session: LastSession | null) => void;
  /** Ignores a count that isn't in `HISTORY_LIMITS` */
  setHistoryLimit: (count: number) => void;
  setLastSeenVersion: (version: string) => void;
  setLastUpdateCheckAt: (at: number) => void;
  setExportPageSize: (size: PageSize) => void;
  setExportOrientation: (orientation: Orientation) => void;
  setSmartTypography: (on: boolean) => void;
  setAutoPairs: (on: boolean) => void;
  setCurlyQuotes: (on: boolean) => void;
  setEmojiShortcodes: (on: boolean) => void;
  setAnalyticsConsent: (consent: AnalyticsConsent) => void;
  setAppearance: (appearance: Appearance) => void;

  // Recent files
  addRecentFile: (file: Omit<RecentFile, 'accessedAt'>) => void;
  removeRecentFile: (path: string) => void;
  clearRecentFiles: () => void;
  addRecentFolder: (folder: Omit<RecentFolder, 'openedAt'>) => void;
  removeRecentFolder: (key: string) => void;
  /**
   * Sets or (null) removes the goal under `key`. `legacyKey` is the document's bare folder path when its goal
   * may still be stored there (see wordGoals); that entry is deleted either way, so the document acted on claims it.
   */
  setWordGoal: (key: string, goal: number | null, legacyKey: string | null) => void;
  /** Re-keys a goal, e.g. from an unsaved tab's id to the path it was first saved to */
  moveWordGoal: (fromKey: string, toKey: string) => void;
}

type PersistedSettings = Pick<
  SettingsState,
  'editor' | 'autoSave' | 'autoSaveInterval' | 'syncScroll' | 'splitRatio' | 'pageWidth' | 'lastSession' | 'recentFiles' | 'recentFolders' | 'wordGoals' | 'historyLimit' | 'lastSeenVersion' | 'lastUpdateCheckAt' | 'exportPageSize' | 'exportOrientation' | 'smartTypography' | 'autoPairs' | 'curlyQuotes' | 'emojiShortcodes' | 'analyticsConsent' | 'appearance'
>;

type KeptTopLevelSettings = Partial<Omit<PersistedSettings, 'editor'>>;

/** What an older save may hold of today's settings; its other keys are dropped on load. */
type SavedSettings = KeptTopLevelSettings & { editor?: Partial<EditorSettings> };

const MAX_RECENT_FILES = 10;

export const MAX_RECENT_FOLDERS = 8;

const SETTINGS_VERSION = 2;

/** Source pane share in percent: the store clamp, the split handle and its double-click reset read this */
export const SPLIT_RATIO = { min: 25, max: 75, defaultValue: 50 } as const;

const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  wordWrap: true,
  lineNumbers: true,
};

const KEPT_TOP_LEVEL_KEYS = [
  'autoSave',
  'autoSaveInterval',
  'syncScroll',
  'splitRatio',
  'pageWidth',
  'lastSession',
  'recentFiles',
  'recentFolders',
  'wordGoals',
  'historyLimit',
  'lastSeenVersion',
  'lastUpdateCheckAt',
  'exportPageSize',
  'exportOrientation',
  'smartTypography',
  'autoPairs',
  'curlyQuotes',
  'emojiShortcodes',
  'analyticsConsent',
  'appearance',
] as const;

function copyIfPresent<K extends (typeof KEPT_TOP_LEVEL_KEYS)[number]>(
  from: KeptTopLevelSettings,
  to: KeptTopLevelSettings,
  key: K
): void {
  const value = from[key];

  if (value !== undefined) to[key] = value;
}

/**
 * Version 0 also stored theme, feature, panel and recent-file-limit settings and more editor fields,
 * none of which are read any more. The default merge is shallow, so a missing key stays omitted
 * (setting it to undefined would overwrite the default) and `editor` is rebuilt whole.
 * Version 1 keyed a folder document's word goal by its bare path ("notes/plan.md"), shared by every folder
 * with that name; a goal moves to its document key when exactly one recent folder has the name. Until
 * version 2 a folder's handle was forgotten when it fell off that list, so it holds every folder still known.
 */
function migrateSettings(saved: SavedSettings, version: number): Partial<PersistedSettings> {
  const kept: Partial<PersistedSettings> = {};

  for (const key of KEPT_TOP_LEVEL_KEYS) copyIfPresent(saved, kept, key);

  if (version < 2 && kept.wordGoals) {
    const folders = kept.recentFolders ?? [];
    const goals: Record<string, number> = {};

    for (const [key, goal] of Object.entries(kept.wordGoals)) goals[tiedDocumentKey(key, folders) ?? key] = goal;

    kept.wordGoals = goals;
  }

  if (saved.editor) {
    kept.editor = {
      wordWrap: saved.editor.wordWrap ?? DEFAULT_EDITOR_SETTINGS.wordWrap,
      lineNumbers: saved.editor.lineNumbers ?? DEFAULT_EDITOR_SETTINGS.lineNumbers,
    };
  }

  return kept;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    immer((set) => ({
      // Initial state
      editor: DEFAULT_EDITOR_SETTINGS,
      autoSave: false,
      autoSaveInterval: 30, // 30 seconds
      syncScroll: true,
      splitRatio: SPLIT_RATIO.defaultValue,
      pageWidth: 'readable',
      lastSession: null,
      recentFiles: [],
      recentFolders: [],
      wordGoals: {},
      historyLimit: DEFAULT_HISTORY_LIMIT,
      lastSeenVersion: null,
      lastUpdateCheckAt: null,
      exportPageSize: 'A4',
      exportOrientation: 'portrait',
      smartTypography: true,
      autoPairs: true,
      curlyQuotes: false,
      emojiShortcodes: true,
      analyticsConsent: 'unset',
      // public/appearance.js and electron/main.cjs (DEFAULT_APPEARANCE) assume the same default; change all three together
      appearance: 'system',

      // Word-count goals; null or 0 removes the goal
      setWordGoal: (key, goal, legacyKey) =>
        set((state) => {
          if (legacyKey !== null) delete state.wordGoals[legacyKey];

          if (goal && goal > 0) state.wordGoals[key] = Math.round(goal);
          else delete state.wordGoals[key];
        }),

      // A tab without a goal leaves any goal already stored for the target alone
      moveWordGoal: (fromKey, toKey) =>
        set((state) => {
          const goal = state.wordGoals[fromKey];

          if (goal === undefined || fromKey === toKey) return;
          state.wordGoals[toKey] = goal;
          delete state.wordGoals[fromKey];
        }),

      // Auto-save
      setAutoSave: (enabled, interval) =>
        set((state) => {
          state.autoSave = enabled;

          if (interval !== undefined) {
            state.autoSaveInterval = interval;
          }
        }),

      setAutoSaveInterval: (seconds) =>
        set((state) => {
          state.autoSaveInterval = seconds;
        }),

      // Markdown editor
      setWordWrap: (on) =>
        set((state) => {
          state.editor.wordWrap = on;
        }),

      setLineNumbers: (on) =>
        set((state) => {
          state.editor.lineNumbers = on;
        }),

      // Sync scroll
      setSyncScroll: (enabled) =>
        set((state) => {
          state.syncScroll = enabled;
        }),

      setSplitRatio: (ratio) =>
        set((state) => {
          state.splitRatio = Math.max(SPLIT_RATIO.min, Math.min(SPLIT_RATIO.max, ratio));
        }),

      setPageWidth: (width) =>
        set((state) => {
          state.pageWidth = width;
        }),

      setLastSession: (session) =>
        set((state) => {
          state.lastSession = session;
        }),

      // Only an offered count, so a stray call can never store 0 and empty every file's history
      setHistoryLimit: (count) =>
        set((state) => {
          if (HISTORY_LIMITS.includes(count)) state.historyLimit = count;
        }),

      setLastSeenVersion: (version) =>
        set((state) => {
          state.lastSeenVersion = version;
        }),

      setLastUpdateCheckAt: (at) =>
        set((state) => {
          state.lastUpdateCheckAt = at;
        }),

      setExportPageSize: (size) =>
        set((state) => {
          state.exportPageSize = size;
        }),

      setExportOrientation: (orientation) =>
        set((state) => {
          state.exportOrientation = orientation;
        }),

      setSmartTypography: (on) =>
        set((state) => {
          state.smartTypography = on;
        }),

      setAutoPairs: (on) =>
        set((state) => {
          state.autoPairs = on;
        }),

      setCurlyQuotes: (on) =>
        set((state) => {
          state.curlyQuotes = on;
        }),

      setEmojiShortcodes: (on) =>
        set((state) => {
          state.emojiShortcodes = on;
        }),

      setAnalyticsConsent: (consent) =>
        set((state) => {
          state.analyticsConsent = consent;
        }),

      setAppearance: (appearance) =>
        set((state) => {
          state.appearance = appearance;
        }),

      // Recent files
      addRecentFile: (file) =>
        set((state) => {
          // Remove if already exists
          state.recentFiles = state.recentFiles.filter((f) => f.path !== file.path);

          // Add to front
          state.recentFiles.unshift({
            ...file,
            accessedAt: Date.now(),
          });

          // Trim to max
          if (state.recentFiles.length > MAX_RECENT_FILES) {
            state.recentFiles = state.recentFiles.slice(0, MAX_RECENT_FILES);
          }
        }),

      removeRecentFile: (path) =>
        set((state) => {
          state.recentFiles = state.recentFiles.filter((f) => f.path !== path);
        }),

      clearRecentFiles: () =>
        set((state) => {
          state.recentFiles = [];
        }),

      // Recent folders: keyed by handle id, so two folders with the same name stay apart
      addRecentFolder: (folder) =>
        set((state) => {
          state.recentFolders = state.recentFolders.filter((f) => f.key !== folder.key);
          state.recentFolders.unshift({ ...folder, openedAt: Date.now() });

          if (state.recentFolders.length > MAX_RECENT_FOLDERS) {
            state.recentFolders = state.recentFolders.slice(0, MAX_RECENT_FOLDERS);
          }
        }),

      removeRecentFolder: (key) =>
        set((state) => {
          state.recentFolders = state.recentFolders.filter((f) => f.key !== key);
        }),
    })),
    {
      name: 'markloom-settings',
      version: SETTINGS_VERSION,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PersistedSettings => ({
        editor: state.editor,
        autoSave: state.autoSave,
        autoSaveInterval: state.autoSaveInterval,
        syncScroll: state.syncScroll,
        splitRatio: state.splitRatio,
        pageWidth: state.pageWidth,
        lastSession: state.lastSession,
        recentFiles: state.recentFiles,
        recentFolders: state.recentFolders,
        wordGoals: state.wordGoals,
        historyLimit: state.historyLimit,
        lastSeenVersion: state.lastSeenVersion,
        lastUpdateCheckAt: state.lastUpdateCheckAt,
        exportPageSize: state.exportPageSize,
        exportOrientation: state.exportOrientation,
        smartTypography: state.smartTypography,
        autoPairs: state.autoPairs,
        curlyQuotes: state.curlyQuotes,
        emojiShortcodes: state.emojiShortcodes,
        analyticsConsent: state.analyticsConsent,
        appearance: state.appearance,
      }),
      // Only saves from an older version reach here.
      // SAFETY: this app wrote the save with JSON.stringify, so a present key has the type it was written with.
      migrate: (saved, version) => migrateSettings(saved as SavedSettings, version),
    }
  )
);

// Whether a raw save was written with this version; a removed or unparsable save never is
function isSaveOfVersion(raw: string | null, version: number): boolean {
  if (raw === null) return false;

  try {
    // A non-object save has no version, and the strict comparison below rejects any other type
    const saved: { version?: number } | null = JSON.parse(raw);

    return saved?.version === version;
  } catch {
    return false;
  }
}

// Another tab or window saved settings: load them here too, so a change shows everywhere without a
// reload. Only a save of this build's version is loaded: rehydrating one from another version
// migrates it and writes it back, so a tab left open on an older release and a tab on a newer one
// would rewrite each other's save forever (and the older one would drop keys it doesn't know).
// Rehydrating a same-version save sets state without saving it back, so tabs don't ping-pong.
window.addEventListener('storage', (event) => {
  const options = useSettingsStore.persist.getOptions();

  if (event.storageArea !== localStorage || event.key !== options.name) return;

  if (!isSaveOfVersion(event.newValue, SETTINGS_VERSION)) return;

  void useSettingsStore.persist.rehydrate();
});

// A hand-edited save can hold any value; an unknown one reads as the default (A4 portrait)

export const selectExportPageSize = (s: SettingsState): PageSize => (s.exportPageSize === 'Letter' ? 'Letter' : 'A4');

export const selectExportOrientation = (s: SettingsState): Orientation =>
  s.exportOrientation === 'landscape' ? 'landscape' : 'portrait';

// Only an explicit false turns it off
export const selectSmartTypography = (s: SettingsState): boolean => s.smartTypography !== false;

// On unless explicitly false
export const selectAutoPairs = (s: SettingsState): boolean => s.autoPairs !== false;

// Off unless explicitly true
export const selectCurlyQuotes = (s: SettingsState): boolean => s.curlyQuotes === true;

// On unless explicitly false
export const selectEmojiShortcodes = (s: SettingsState): boolean => s.emojiShortcodes !== false;

// A hand-edited value counts as no answer, so the consent bar asks again
export const selectAnalyticsConsent = (s: SettingsState): AnalyticsConsent =>
  s.analyticsConsent === 'granted' || s.analyticsConsent === 'denied' ? s.analyticsConsent : 'unset';

// Only 'light' and 'dark' override the 'system' default; public/appearance.js applies the same rule
export const selectAppearance = (s: SettingsState): Appearance =>
  s.appearance === 'light' || s.appearance === 'dark' ? s.appearance : 'system';
