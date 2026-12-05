// Browser-based File System Access API implementation
import { nanoid } from 'nanoid';
import { isMarkdownFile, isMermaidFile } from '@/lib/utils';
import type { FileNode } from '../types';
import {
  FOLDER_KEY_PREFIX,
  ROOT_KEY,
  ensurePermission,
  listFolderKeys,
  recallDirectoryHandle,
  recallFileHandle,
  rememberHandle,
} from './handleStore';

// The three kinds of document path. Only this file tells them apart (see storeFor):
// - "desktop:C:/Users/me/notes/plan.md": a file the OS handed to the desktop app, or a file in a folder handed
//   to it (the folder itself is then the open root, "desktop:C:/Users/me/notes"), read through the Electron bridge
// - "file://<id>/plan.md": a file opened on its own (Open file, Save as outside the open folder, or handed to the installed web app by the OS; see standalonePathFor)
// - "<open folder name>/sub/plan.md": a file inside the open folder. Only the open folder's documents keep such
//   paths: opening another folder, which may have the same name, detaches the previous one's (see openRoot)
const DESKTOP_PREFIX = 'desktop:';

const STANDALONE_PREFIX = 'file://';

/**
 * The open folder and the handles of folders inside it, keyed by path ("notes/sub"). Opening a folder
 * replaces the whole object, so a walk still running in the previous folder fills a cache nobody reads.
 */
interface OpenFolder {
  readonly handle: FileSystemDirectoryHandle;
  /** The folder's identity, the key its handle is remembered under (see folderKeyFor) */
  readonly key: string;
  readonly folders: Map<string, FileSystemDirectoryHandle>;
}

let openFolder: OpenFolder | null = null;

/**
 * The folder name a folder path starts with ("notes" for "notes/plan.md"); null for a desktop or standalone
 * path, a document key, or a path with no folder (an unsaved tab's id).
 */
export function folderNameOf(path: string): string | null {
  if (isDesktopPath(path) || path.startsWith(STANDALONE_PREFIX) || path.startsWith(FOLDER_KEY_PREFIX)) return null;

  const slash = path.indexOf('/');

  return slash > 0 ? path.slice(0, slash) : null;
}

/** The document key of a folder path in the folder remembered under `folderKey` */
export function keyInFolder(folderKey: string, path: string): string {
  return `${folderKey}/${path}`;
}

/**
 * What per-document data (word goals) is keyed by: "<folder key>/<path>" for a document of the open folder,
 * so two folders with the same name keep theirs apart; any other path is unique already and is its own key.
 * Safe to read in a store selector: the open folder's key never changes while a tab holds one of its paths,
 * because opening the same folder again keeps its key (folderKeyFor) and opening another one detaches the
 * old folder's tabs to new paths (openRoot), which re-runs the selector.
 */
export function documentKey(path: string): string {
  return openFolder && folderNameOf(path) === openFolder.handle.name ? keyInFolder(openFolder.key, path) : path;
}

/**
 * The document key of a folder path saved before folders had keys, when exactly one of `folders` has the
 * folder's name; null when none or several do, so the path can't be tied to one folder for certain.
 */
export function tiedDocumentKey(path: string, folders: readonly { key: string; name: string }[]): string | null {
  const name = folderNameOf(path);

  if (name === null) return null;

  const matches = folders.filter((f) => f.name === name);

  return matches.length === 1 ? keyInFolder(matches[0].key, path) : null;
}

// Store for individual file handles (for files opened via Open File dialog)
const fileHandleCache = new Map<string, FileSystemFileHandle>();

// Check if File System Access API is supported
export function isFileSystemSupported(): boolean {
  return 'showOpenFilePicker' in window && 'showDirectoryPicker' in window;
}

/**
 * Where documents of a folder that is no longer open now live: folder path → standalone path, or null
 * when the file is gone. Their folder paths would name files of the new folder when it has the same name.
 */
export type DetachedDocuments = Map<string, string | null>;

/**
 * Makes `handle` the open folder. When it replaces another folder, the documents in `openPaths` that
 * belong to that folder are detached from it (see DetachedDocuments); the same folder again keeps them.
 * Call it last, with nothing awaited after it: the caller repoints its tabs before anything reads them.
 */
async function openRoot(
  handle: FileSystemDirectoryHandle,
  key: string,
  openPaths: readonly string[]
): Promise<DetachedDocuments> {
  const previous = openFolder?.handle;
  const replaced = !!previous && !(await previous.isSameEntry(handle));
  const detached: DetachedDocuments = replaced ? await detachDocuments(previous, openPaths) : new Map();

  openFolder = { handle, key, folders: new Map() };

  return detached;
}

// Each document of `folder` gets the standalone path of the same file, so it stays readable and writable
async function detachDocuments(folder: FileSystemDirectoryHandle, paths: readonly string[]): Promise<DetachedDocuments> {
  const detached: DetachedDocuments = new Map();

  for (const path of paths) {
    if (isDesktopPath(path) || path.startsWith(STANDALONE_PREFIX)) continue;

    const parts = path.split('/').filter(Boolean);
    const name = parts.pop();

    if (parts.shift() !== folder.name || !name) continue;

    try {
      let dir = folder;

      for (const part of parts) dir = await dir.getDirectoryHandle(part);

      detached.set(path, await adoptFileHandle(await dir.getFileHandle(name)));
    } catch {
      // Deleted or moved outside Markloom, or access withdrawn
      detached.set(path, null);
    }
  }

  return detached;
}

// The pickers reject with an AbortError when the user cancels them
function isAbortError(error: unknown): error is DOMException {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** A folder just opened: its name, the key its handle is remembered under (see openRecentFolder), and the documents it detached */
export interface OpenedFolder {
  name: string;
  key: string;
  detached: DetachedDocuments;
}

/**
 * The key of a remembered folder that is the same folder as `handle`, or a new one. Keyed by id, not name:
 * two folders called "docs" are two entries, and picking the same folder again finds its key.
 */
async function folderKeyFor(handle: FileSystemDirectoryHandle): Promise<string> {
  if (openFolder && (await isSameFolder(openFolder.handle, handle))) return openFolder.key;

  for (const key of await listFolderKeys()) {
    const known = await recallDirectoryHandle(key);

    if (known && (await isSameFolder(known, handle))) return key;
  }

  return `${FOLDER_KEY_PREFIX}${nanoid(8)}`;
}

// A remembered handle whose folder is gone may reject; it is then not the folder being opened
async function isSameFolder(a: FileSystemDirectoryHandle, b: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    return await a.isSameEntry(b);
  } catch {
    return false;
  }
}

/**
 * Asks for a folder and opens it; a folder picked again keeps its key.
 * `openPaths` are the paths of the open documents (see openRoot).
 */
export async function openFolderDialog(openPaths: readonly string[]): Promise<OpenedFolder | null> {
  try {
    const handle = await window.showDirectoryPicker({
      mode: 'readwrite',
    });

    void rememberHandle(ROOT_KEY, handle);
    const key = await folderKeyFor(handle);
    void rememberHandle(key, handle);
    const detached = await openRoot(handle, key, openPaths);

    return { name: handle.name, key, detached };
  } catch (error) {
    if (!isAbortError(error)) {
      console.error('Error opening folder:', error);
    }

    return null;
  }
}

export type RememberedFolderResult =
  | { status: 'opened'; name: string; handle: FileSystemDirectoryHandle; detached: DetachedDocuments }
  | { status: 'missing' | 'denied' };

/**
 * Opens the folder whose handle is remembered under `key`. Call it straight from a click, with no
 * await before it: the browser may need to ask for access again. 'missing' when no handle is stored
 * or the folder can't be listed (deleted or moved on disk), 'denied' when access wasn't granted.
 * `openPaths` are the paths of the open documents (see openRoot).
 */
async function openRememberedFolder(storedKey: string, openPaths: readonly string[]): Promise<RememberedFolderResult> {
  const handle = await recallDirectoryHandle(storedKey);

  if (!handle) return { status: 'missing' };

  if (!(await ensurePermission(handle))) return { status: 'denied' };

  // A stored handle outlives its folder; only listing it tells
  try {
    await handle.values().next();
  } catch {
    return { status: 'missing' };
  }

  // The last session's folder is remembered under ROOT_KEY too; its identity is its folder: key.
  // Refreshing that key's handle keeps a folder in use from being the one dropped (see rememberHandle).
  const key = storedKey === ROOT_KEY ? await folderKeyFor(handle) : storedKey;
  void rememberHandle(key, handle);
  const detached = await openRoot(handle, key, openPaths);

  return { status: 'opened', name: handle.name, handle, detached };
}

/** Reopens a recent folder (see openRememberedFolder) and makes it the folder the next launch restores. */
export async function openRecentFolder(key: string, openPaths: readonly string[]): Promise<RememberedFolderResult> {
  const result = await openRememberedFolder(key, openPaths);

  if (result.status === 'opened') void rememberHandle(ROOT_KEY, result.handle);

  return result;
}

/** Gives a standalone file its path and keeps its handle (here and in IndexedDB), so it can be read and saved later. */
export async function adoptFileHandle(handle: FileSystemFileHandle): Promise<string> {
  const path = await standalonePathFor(handle);
  fileHandleCache.set(path, handle);
  void rememberHandle(path, handle);

  return path;
}

// Open file dialog
export async function openFileDialog(): Promise<{ path: string; content: string } | null> {
  try {
    const [fileHandle] = await window.showOpenFilePicker({
      types: [
        {
          description: 'Markdown Files',
          accept: {
            'text/markdown': ['.md', '.markdown', '.mdx'],
          },
        },
        {
          description: 'Mermaid Diagrams',
          accept: {
            'text/plain': ['.mmd'],
          },
        },
        {
          description: 'Text Files',
          accept: {
            'text/plain': ['.txt', '.text'],
          },
        },
      ],
      excludeAcceptAllOption: false,
      multiple: false,
    });

    const file = await fileHandle.getFile();
    const content = normalizeLineEndings(await file.text());
    const filePath = await adoptFileHandle(fileHandle);

    return {
      path: filePath,
      content,
    };
  } catch (error) {
    if (!isAbortError(error)) {
      console.error('Error opening file:', error);
    }

    return null;
  }
}

/**
 * The folder path of a file inside the open folder ("notes/sub/plan.md"), or null when it lies outside it
 * or another folder opened meanwhile. A file saved there stays in the folder, so its relative images resolve.
 */
async function openFolderPathFor(handle: FileSystemFileHandle): Promise<string | null> {
  const folder = openFolder;

  if (!folder) return null;

  const parts = await folder.handle.resolve(handle);

  if (!parts || openFolder !== folder) return null;

  return [folder.handle.name, ...parts].join('/');
}

/**
 * Save-as dialog. Returns the new file's path (writable later via writeFile), or null if cancelled:
 * a folder path when the file is inside the open folder, otherwise a standalone one.
 */
export async function saveFileDialog(
  content: string,
  suggestedName: string = 'document.md'
): Promise<string | null> {
  try {
    const handle = await window.showSaveFilePicker({
      suggestedName,
      types: [
        {
          description: 'Markdown File',
          accept: { 'text/markdown': ['.md', '.markdown'] },
        },
      ],
    });

    await writeHandle(handle, content);

    return (await openFolderPathFor(handle)) ?? (await adoptFileHandle(handle));
  } catch (error) {
    if (isAbortError(error)) return null;
    throw error;
  }
}

/**
 * Lists a directory's folders and the documents Markloom opens (Markdown and Mermaid); hidden entries
 * and other files are left out. Subdirectories come back with `children` undefined (not loaded yet).
 * Throws when no folder is open or the directory can't be read, so a failure never looks like an empty folder.
 * A desktop path lists through the Electron bridge (the desktop app's main process skips hidden entries too).
 */
export async function readDirectory(path: string): Promise<FileNode[]> {
  try {
    const nodes = isDesktopPath(path) ? await readDesktopDirectory(path) : await readFolderDirectory(path);

    // Sort: directories first, then alphabetically
    nodes.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) {
        return a.isDirectory ? -1 : 1;
      }

      return a.name.localeCompare(b.name);
    });

    return nodes;
  } catch (error) {
    console.error('Error reading directory:', error);
    throw error;
  }
}

async function readDesktopDirectory(path: string): Promise<FileNode[]> {
  const entries = await desktopBridge().listFolder(osPathOf(path));

  return entries.flatMap(({ name, isDirectory }) =>
    isDirectory || isMarkdownFile(name) || isMermaidFile(name) ? [{ name, path: `${path}/${name}`, isDirectory }] : []
  );
}

async function readFolderDirectory(path: string): Promise<FileNode[]> {
  const dirParts = partsBelowRoot(path);

  return inFolder(dirParts, { create: false }, async (dir, folders) => {
    const entries: FileNode[] = [];

    for await (const entry of dir.values()) {
      // Skip hidden files
      if (entry.name.startsWith('.')) continue;

      const childPath = `${path}/${entry.name}`;

      // Cache directory handles as we find them, under the keys inFolder looks up
      if (entry.kind === 'directory') {
        // SAFETY: an entry whose kind is 'directory' is a FileSystemDirectoryHandle
        folders.set(childPath, entry as FileSystemDirectoryHandle);
      } else if (!isMarkdownFile(entry.name) && !isMermaidFile(entry.name)) {
        continue;
      }

      entries.push({
        name: entry.name,
        path: childPath,
        isDirectory: entry.kind === 'directory',
      });
    }

    return entries;
  });
}

/**
 * Identity for a file opened on its own: "file://<id>/<name>". The id keeps two files
 * that share a name (say a/README.md and b/README.md) apart; the same file opened
 * again gets its existing id back.
 */
async function standalonePathFor(handle: FileSystemFileHandle): Promise<string> {
  for (const [path, known] of fileHandleCache) {
    if (await known.isSameEntry(handle)) return path;
  }

  return `${STANDALONE_PREFIX}${nanoid(8)}/${handle.name}`;
}

/** Display name for any document path (folder path, standalone file, or desktop file) */
export function documentName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function desktopPathFor(osPath: string): string {
  return DESKTOP_PREFIX + osPath.replace(/\\/g, '/');
}

/** A document or folder the desktop app reads through its main process (see the path kinds above) */
export function isDesktopPath(path: string): boolean {
  return path.startsWith(DESKTOP_PREFIX);
}

function osPathOf(path: string): string {
  return path.slice(DESKTOP_PREFIX.length);
}

const MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  pdf: 'application/pdf',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
};

function mimeTypeFor(name: string): string {
  return MIME_BY_EXTENSION[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
}

function desktopBridge() {
  const bridge = window.markloomDesktop;

  if (!bridge?.readFile) throw new Error('Desktop file access is not available');

  return bridge;
}

// The editor works in LF; Windows files arrive as CRLF and would trip line-based parsing
function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

async function writeHandle(handle: FileSystemFileHandle, content: string | Blob): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

// A file opened on its own (not via a folder): from this session, or remembered from a past one
async function standaloneHandle(path: string): Promise<FileSystemFileHandle> {
  const cached = fileHandleCache.get(path);

  if (cached) return cached;

  const remembered = await recallFileHandle(path);

  if (!remembered || !(await ensurePermission(remembered))) {
    throw new Error(`No access to ${documentName(path)}; open it again with Open file`);
  }

  fileHandleCache.set(path, remembered);

  return remembered;
}

/**
 * Reopens the folder from the last session. Must run from a user gesture (a click)
 * when the browser needs to ask for permission again. Null when access wasn't granted
 * or the folder is gone. `openPaths` are the paths of the open documents (see openRoot).
 */
export async function restoreRememberedFolder(
  openPaths: readonly string[]
): Promise<{ name: string; detached: DetachedDocuments } | null> {
  const result = await openRememberedFolder(ROOT_KEY, openPaths);

  return result.status === 'opened' ? { name: result.name, detached: result.detached } : null;
}

// ---------------------------------------------------------------------------
// Walking the open folder

function currentFolder(): OpenFolder {
  if (!openFolder) throw new Error('No folder is open');

  return openFolder;
}

// The segments below the open folder: "notes/sub/b.md" → ["sub", "b.md"]. A path from another folder is refused.
function partsBelowRoot(path: string): string[] {
  const [first, ...rest] = path.split('/').filter(Boolean);

  if (first !== currentFolder().handle.name) throw new Error(`Not in the open folder: ${path}`);

  return rest;
}

function folderPartsOf(path: string): { dirParts: string[]; name: string } {
  const dirParts = partsBelowRoot(path);
  const name = dirParts.pop();

  if (!name) throw new Error(`Invalid path: ${path}`);

  return { dirParts, name };
}

// Drops the cached handles on the way to a folder, so the next walk starts from the open folder again
function forgetFolders({ handle, folders }: OpenFolder, dirParts: string[]): void {
  let key = handle.name;

  for (const part of dirParts) {
    key = `${key}/${part}`;
    folders.delete(key);
  }
}

/**
 * Runs `use` on the folder at `dirParts` below the open folder, creating missing folders when `create` is set.
 * A missing folder on the way (a NotFoundError) becomes "Folder not found"; every other error, such as a revoked
 * permission or a file where a folder should be, passes through unchanged.
 * When something fails, a cached handle on the way may point at a folder deleted or replaced outside
 * Markloom, so they are all dropped; a read that only found no such entry in the folder keeps them.
 */
async function inFolder<T>(
  dirParts: string[],
  { create }: { create: boolean },
  use: (dir: FileSystemDirectoryHandle, folders: OpenFolder['folders']) => Promise<T>
): Promise<T> {
  const root = currentFolder();
  let dir = root.handle;
  let key = root.handle.name;
  let usedCache = false;

  try {
    for (const part of dirParts) {
      key = `${key}/${part}`;
      const cached = root.folders.get(key);

      usedCache ||= !!cached;
      dir = cached ?? (await dir.getDirectoryHandle(part, { create }));
      root.folders.set(key, dir);
    }
  } catch (error) {
    forgetFolders(root, dirParts);

    if (error instanceof DOMException && error.name === 'NotFoundError') throw new Error(`Folder not found: ${key}`);

    throw error;
  }

  try {
    return await use(dir, root.folders);
  } catch (error) {
    const notFound = error instanceof DOMException && error.name === 'NotFoundError';

    if (!create && notFound) throw error;

    forgetFolders(root, dirParts);

    // A write into a cached folder deleted outside Markloom: walk once more from the open folder, which recreates it
    if (create && usedCache && notFound) return inFolder(dirParts, { create }, use);

    throw error;
  }
}

// ---------------------------------------------------------------------------
// One store per kind of path

interface DocumentStore {
  /** False for a file opened on its own: there is no folder to resolve `assets/x.png` or `../b.md` against */
  readonly canResolveRelative: boolean;
  read(path: string): Promise<File>;
  /** Creates the file, and any missing folders on the way, when it doesn't exist */
  write(path: string, content: string | Blob): Promise<void>;
  /**
   * The file's version (see fileVersion) without loading its contents; rejects when the file can't be reached.
   * Left out when `read` already returns a File that loads its bytes only when asked, so its metadata is the version.
   */
  version?(path: string): Promise<string>;
}

const desktopStore: DocumentStore = {
  canResolveRelative: true,

  async read(path) {
    const { bytes, mtimeMs } = await desktopBridge().readFile(osPathOf(path));
    const name = documentName(path);

    return new File([new Uint8Array(bytes)], name, { type: mimeTypeFor(name), lastModified: Math.trunc(mtimeMs) });
  },

  async write(path, content) {
    const data = typeof content === 'string' ? content : new Uint8Array(await content.arrayBuffer());
    await desktopBridge().writeFile(osPathOf(path), data);
  },

  async version(path) {
    const { mtimeMs, size } = await desktopBridge().statFile(osPathOf(path));

    return versionOf(mtimeMs, size);
  },
};

// Handles return a File that reads its bytes only when asked, so its metadata is the version
const standaloneStore: DocumentStore = {
  canResolveRelative: false,

  async read(path) {
    return (await standaloneHandle(path)).getFile();
  },

  async write(path, content) {
    await writeHandle(await standaloneHandle(path), content);
  },
};

const folderStore: DocumentStore = {
  canResolveRelative: true,

  async read(path) {
    const { dirParts, name } = folderPartsOf(path);

    try {
      return await inFolder(dirParts, { create: false }, async (dir) => (await dir.getFileHandle(name)).getFile());
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') throw new Error(`File not found: ${path}`);

      throw error;
    }
  },

  async write(path, content) {
    const { dirParts, name } = folderPartsOf(path);

    await inFolder(dirParts, { create: true }, async (dir) =>
      writeHandle(await dir.getFileHandle(name, { create: true }), content)
    );
  },
};

function storeFor(path: string): DocumentStore {
  if (isDesktopPath(path)) return desktopStore;

  if (path.startsWith(STANDALONE_PREFIX)) return standaloneStore;

  return folderStore;
}

/** Whether relative links and images in the document at `path` can be resolved (false for a file opened on its own) */
export function canResolveRelative(path: string | null): path is string {
  return !!path && storeFor(path).canResolveRelative;
}

export function readFileBlob(path: string): Promise<File> {
  return storeFor(path).read(path);
}

// A file's modified time (whole milliseconds) and size: when either changes, its contents did
function versionOf(modifiedMs: number, size: number): string {
  return `${Math.trunc(modifiedMs)}:${size}`;
}

export function fileVersion(file: File): string {
  return versionOf(file.lastModified, file.size);
}

/** The version of the file at `path`, read without loading its contents. */
export async function readFileVersion(path: string): Promise<string> {
  const store = storeFor(path);

  return store.version ? store.version(path) : fileVersion(await store.read(path));
}

/** The file at `path` when its version is no longer `version`, or null when it is unchanged. Reads it once either way. */
export async function readChangedFile(path: string, version: string): Promise<File | null> {
  const store = storeFor(path);

  if (store.version) return (await store.version(path)) === version ? null : store.read(path);

  const file = await store.read(path);

  return fileVersion(file) === version ? null : file;
}

// Read file contents
export async function readFile(path: string): Promise<string> {
  const file = await readFileBlob(path);

  return normalizeLineEndings(await file.text());
}

/** Writes the file, creating it (and any missing folders) when it doesn't exist */
export function writeFile(path: string, content: string | Blob): Promise<void> {
  return storeFor(path).write(path, content);
}

// ---------------------------------------------------------------------------
// New files and folders from the file tree

export type EntryKind = 'file' | 'folder';

const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

// Characters Windows refuses in a name, besides the path separators and control characters
const FORBIDDEN_CHARACTERS = /[<>:"|?*]/;

const hasControlCharacter = (name: string) => [...name].some((char) => char.charCodeAt(0) < 0x20);

/**
 * Why `name` can't be used for a new entry, or null when it can. The Windows rules apply everywhere,
 * since folders get synced to Windows machines; the dot and node_modules rules keep the new entry
 * from being one the tree hides.
 */
export function entryNameProblem(name: string, kind: EntryKind): string | null {
  const trimmed = name.trim();

  if (!trimmed) return 'Enter a name';

  if (/[/\\]/.test(trimmed)) return "A name can't contain / or \\";

  if (FORBIDDEN_CHARACTERS.test(trimmed) || hasControlCharacter(trimmed)) return 'A name can\'t contain < > : " | ? *';

  if (trimmed.startsWith('.')) return 'Names starting with a dot are hidden from the file tree';

  if (trimmed.endsWith('.')) return "A name can't end with a dot";

  if (RESERVED_WINDOWS_NAMES.test(trimmed.split('.')[0])) return 'That name is reserved by Windows';

  if (kind === 'folder' && trimmed === 'node_modules') return 'node_modules folders are hidden from the file tree';

  return null;
}

/**
 * The file name a document gets: `.<extension>` (`.md` for a new file, the old one for a rename) is added
 * unless the name already ends in a document extension the tree shows
 */
export function documentFileName(name: string, extension = 'md'): string {
  const trimmed = name.trim();

  return isMarkdownFile(trimmed) || isMermaidFile(trimmed) ? trimmed : `${trimmed}.${extension}`;
}

/** Creates an empty file or a folder at `path` inside an existing folder. Never overwrites: 'exists' when the name is taken. */
export async function createEntry(path: string, kind: EntryKind): Promise<'created' | 'exists'> {
  if (isDesktopPath(path)) {
    const bridge = desktopBridge();

    return kind === 'file' ? bridge.createFile(osPathOf(path)) : bridge.createFolder(osPathOf(path));
  }

  const { dirParts, name } = folderPartsOf(path);

  return inFolder(dirParts, { create: false }, async (dir) => {
    if (await isNameTaken(dir, name)) return 'exists';

    // Neither call empties an entry that appeared meanwhile: an existing file or folder is returned as it is
    if (kind === 'file') await dir.getFileHandle(name, { create: true });
    else await dir.getDirectoryHandle(name, { create: true });

    return 'created';
  });
}

// ---------------------------------------------------------------------------
// Renaming from the file tree

const NO_FILE_MOVE = "This browser can't rename files";

function canMoveFiles(): boolean {
  return typeof FileSystemFileHandle !== 'undefined' && 'move' in FileSystemFileHandle.prototype;
}

/** Why the entry at `path` can't be renamed or moved here, or null when it can */
export function renameBlocker(path: string, kind: EntryKind): string | null {
  // The desktop bridge has no rename yet, and a file opened on its own has no folder to rename in
  if (isDesktopPath(path) || path.startsWith(STANDALONE_PREFIX)) return "Renaming isn't available for this file";

  // Chromium moves files only: a FileSystemDirectoryHandle has no move()
  if (kind === 'folder') return "Folders can't be renamed in a folder opened this way";

  return canMoveFiles() ? null : NO_FILE_MOVE;
}

/**
 * Renames a file of the open folder, or moves it into another folder of it. Never overwrites: 'exists' when
 * another entry has the new name, ignoring case as Windows does (a case-only rename of the file itself is allowed).
 */
export async function renameEntry(from: string, to: string, kind: EntryKind): Promise<'renamed' | 'exists'> {
  const blocker = renameBlocker(from, kind);

  if (blocker) throw new Error(blocker);

  const source = folderPartsOf(from);
  const target = folderPartsOf(to);
  const taken = target.name.toLowerCase();

  try {
    if (source.dirParts.join('/') !== target.dirParts.join('/')) {
      return await inFolder(source.dirParts, { create: false }, async (sourceDir) => {
        const handle = await sourceDir.getFileHandle(source.name);

        return inFolder(target.dirParts, { create: false }, async (targetDir) => {
          // No entry of the target folder is the source, so any match is taken
          for await (const entry of targetDir.values()) {
            if (entry.name.toLowerCase() === taken) return 'exists';
          }

          if (!handle.move) throw new Error(NO_FILE_MOVE);

          // move() overwrites: a file another program creates between the check above and this call is replaced
          await handle.move(targetDir, target.name);

          return 'renamed';
        });
      });
    }

    return await inFolder(source.dirParts, { create: false }, async (dir) => {
      for await (const entry of dir.values()) {
        if (entry.name !== source.name && entry.name.toLowerCase() === taken) return 'exists';
      }

      const handle = await dir.getFileHandle(source.name);

      if (!handle.move) throw new Error(NO_FILE_MOVE);

      // move() overwrites: a file another program creates between the check above and this call is replaced
      await handle.move(target.name);

      return 'renamed';
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') throw new Error(`File not found: ${from}`);

    throw error;
  }
}

// A file of that name opens; a folder of that name rejects with a TypeMismatchError
async function isNameTaken(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name);

    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TypeMismatchError') return true;

    if (error instanceof DOMException && error.name === 'NotFoundError') return false;

    throw error;
  }
}

// ---------------------------------------------------------------------------
// Deleting from the file tree

/**
 * Deletes a file, or a folder with everything in it, from the open folder. For good: the File System
 * Access API has no recycle bin. A desktop path or a file opened on its own is refused.
 */
export async function deleteEntry(path: string, kind: EntryKind): Promise<void> {
  if (isDesktopPath(path) || path.startsWith(STANDALONE_PREFIX)) throw new Error("Deleting isn't available for this file");

  const { dirParts, name } = folderPartsOf(path);

  try {
    // A folder that isn't empty needs recursive, or removeEntry rejects with an InvalidModificationError
    await inFolder(dirParts, { create: false }, (dir) => dir.removeEntry(name, { recursive: kind === 'folder' }));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      throw new Error(`${kind === 'folder' ? 'Folder' : 'File'} not found: ${path}`);
    }

    throw error;
  }

  if (kind === 'folder') forgetFolderTree(currentFolder(), path);
}

// Drops the cached handles of a deleted folder and the folders inside it: a handle to a deleted folder
// rejects every call with a NotFoundError, which isNameTaken would read as "free"
function forgetFolderTree({ folders }: OpenFolder, path: string): void {
  for (const key of folders.keys()) {
    if (key === path || key.startsWith(`${path}/`)) folders.delete(key);
  }
}

/** Whether the file can be reached; checks its version, so no contents are loaded */
export async function fileExists(path: string): Promise<boolean> {
  try {
    await readFileVersion(path);

    return true;
  } catch {
    return false;
  }
}
