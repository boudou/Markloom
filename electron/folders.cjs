// Trusted folders: which files and folders the page may reach, and the IPC handlers that reach them.
// The page may read and write only inside folders the user opened a file from or handed over, or,
// for a file in a broad folder (home, a drive root), only that file and its assets/ folder. A broad
// folder itself is never opened.
const { app, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const DOCUMENT_EXTENSIONS = /\.(md|markdown|mdx|mmd|txt)$/i;
const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico|tiff?)$/i;

// Even inside a trusted folder the page reaches only what a document needs: documents,
// the images and PDFs they link, and new images in an assets/ folder (where dropped
// images go). Keys, configs and executables stay out of reach.
const canRead = (file) => DOCUMENT_EXTENSIONS.test(file) || IMAGE_EXTENSIONS.test(file) || /\.pdf$/i.test(file);
const canWrite = (file) =>
  DOCUMENT_EXTENSIONS.test(file) ||
  (IMAGE_EXTENSIONS.test(file) && path.basename(path.dirname(file)).toLowerCase() === 'assets');
// New entries from the file tree: documents and folders, never hidden ones (the tree leaves those out)
const canCreateFile = (file) => DOCUMENT_EXTENSIONS.test(file) && !path.basename(file).startsWith('.');
const canCreateFolder = (dir) => !path.basename(dir).startsWith('.');

const trustFile = () => path.join(app.getPath('userData'), 'trusted-folders.json');
let trustedDirs = new Set();
let trustedFiles = new Set();

// Opening ~/notes.md must not hand the page the whole home folder
function isBroadFolder(dir) {
  return dir === path.parse(dir).root || dir === os.homedir();
}

// Real paths, so a symlink inside a trusted folder cannot lead the page elsewhere
function realPaths(paths) {
  return paths.flatMap((p) => {
    try {
      return [fs.realpathSync(p)];
    } catch {
      return [];
    }
  });
}

function loadTrust() {
  try {
    const saved = JSON.parse(fs.readFileSync(trustFile(), 'utf8'));
    // Older versions saved a plain list of folders
    const { dirs = [], files = [] } = Array.isArray(saved) ? { dirs: saved } : saved;
    trustedDirs = new Set(realPaths(dirs).filter((dir) => !isBroadFolder(dir)));
    trustedFiles = new Set(realPaths(files));
  } catch {
    trustedDirs = new Set();
    trustedFiles = new Set();
  }
}

function saveTrust() {
  try {
    fs.writeFileSync(trustFile(), JSON.stringify({ dirs: [...trustedDirs], files: [...trustedFiles] }));
  } catch {
    // Not fatal: access still works for this session
  }
}

function trustFolderOf(filePath) {
  let file;
  try {
    file = fs.realpathSync(path.resolve(filePath));
  } catch {
    return;
  }
  const dir = path.dirname(file);
  if (isBroadFolder(dir)) {
    if (trustedFiles.has(file)) return;
    trustedFiles.add(file);
    trustedDirs.add(path.join(dir, 'assets'));
  } else {
    if (trustedDirs.has(dir)) return;
    trustedDirs.add(dir);
  }
  saveTrust();
}

// Trusts a folder handed over by the OS. The native real path gives the true case on Windows,
// which is what assertTrusted's fs.promises.realpath compares against (and what isBroadFolder needs).
function trustFolder(dir) {
  let real;
  try {
    real = fs.realpathSync.native(dir);
  } catch {
    return false;
  }
  if (isBroadFolder(real)) return false;
  if (!trustedDirs.has(real)) {
    trustedDirs.add(real);
    saveTrust();
  }
  return true;
}

// Follows symlinks for the part of the path that exists; a file still to be created
// resolves through its nearest existing parent folder.
async function realPathOf(filePath) {
  const resolved = path.resolve(filePath);
  const missing = [];
  let existing = resolved;
  for (;;) {
    try {
      return path.join(await fs.promises.realpath(existing), ...missing.reverse());
    } catch (error) {
      const parent = path.dirname(existing);
      if (error.code !== 'ENOENT' || parent === existing) throw error;
      missing.push(path.basename(existing));
      existing = parent;
    }
  }
}

/**
 * Resolves the path and checks it is trusted and of a kind `allowed` accepts (checked on the
 * real path, so a `notes.md` symlink to a key file is refused). Use the returned path for the access.
 */
async function assertTrusted(filePath, allowed) {
  const denied = new Error('Markloom does not have access to that location');
  if (typeof filePath !== 'string') throw denied;
  let real;
  try {
    real = await realPathOf(filePath);
  } catch {
    throw denied;
  }
  if (!(isInTrustedDir(real) || trustedFiles.has(real)) || !allowed(real)) throw denied;
  return real;
}

// Strictly inside a trusted folder (a trusted folder is not inside itself)
function isInTrustedDir(real) {
  return [...trustedDirs].some((dir) => real.startsWith(dir + path.sep));
}

// 'directory', 'file' or null (anything else, or a symlink leading outside the trusted folders)
async function entryKind(fullPath, entry) {
  if (!entry.isSymbolicLink()) {
    if (entry.isDirectory()) return 'directory';
    return entry.isFile() ? 'file' : null;
  }
  try {
    const target = await fs.promises.realpath(fullPath);
    if (!(trustedDirs.has(target) || isInTrustedDir(target))) return null;
    const stat = await fs.promises.stat(target);
    if (stat.isDirectory()) return 'directory';
    return stat.isFile() && DOCUMENT_EXTENSIONS.test(target) ? 'file' : null;
  } catch {
    return null;
  }
}

// A taken name is 'exists' rather than a throw: a thrown message reaches the page prefixed
// with "Error invoking remote method…", which can't be shown to the user.
async function createdOrExists(create) {
  try {
    await create();
  } catch (error) {
    if (error.code === 'EEXIST') return 'exists';
    throw error;
  }
  return 'created';
}

// The file-access channels. Each one first checks the request comes from the app's own page.
function registerFolderIpc(assertFromApp) {
  // One level of a trusted folder: its subfolders and the documents in it, as names only, so no
  // symlink target's real path reaches the page. Hidden entries and node_modules are left out, and a
  // symlink (or Windows junction) is listed only when its target is trusted too.
  ipcMain.handle('list-folder', async (event, dirPath) => {
    assertFromApp(event);
    const denied = new Error('Markloom does not have access to that location');
    if (typeof dirPath !== 'string') throw denied;
    let real;
    try {
      real = await fs.promises.realpath(path.resolve(dirPath));
      if (!(trustedDirs.has(real) || isInTrustedDir(real))) throw denied;
      if (!(await fs.promises.stat(real)).isDirectory()) throw denied;
    } catch {
      throw denied;
    }

    const entries = [];
    for (const entry of await fs.promises.readdir(real, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const kind = await entryKind(path.join(real, entry.name), entry);
      if (kind === 'directory' && entry.name !== 'node_modules') {
        entries.push({ name: entry.name, isDirectory: true });
      } else if (kind === 'file' && DOCUMENT_EXTENSIONS.test(entry.name)) {
        entries.push({ name: entry.name, isDirectory: false });
      }
    }
    return entries;
  });

  // The bytes and their modified time in one call. Stat comes first: a write between the two
  // then costs one extra re-read later, never a new time on old bytes (a stale image for good)
  ipcMain.handle('read-file', async (event, filePath) => {
    assertFromApp(event);
    const file = await fs.promises.open(await assertTrusted(filePath, canRead), 'r');
    try {
      const { mtimeMs } = await file.stat();
      return { bytes: await file.readFile(), mtimeMs };
    } finally {
      await file.close();
    }
  });

  // Lets the preview check whether an image changed without reading it
  ipcMain.handle('stat-file', async (event, filePath) => {
    assertFromApp(event);
    const { mtimeMs, size } = await fs.promises.stat(await assertTrusted(filePath, canRead));
    return { mtimeMs, size };
  });

  ipcMain.handle('write-file', async (event, filePath, data) => {
    assertFromApp(event);
    if (typeof data !== 'string' && !(data instanceof Uint8Array)) throw new Error('Unsupported file contents');
    const target = await assertTrusted(filePath, canWrite);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, data);
  });

  // Creates an empty document; never overwrites (wx). 'exists' when the name is taken by a file or folder
  ipcMain.handle('create-file', async (event, filePath) => {
    assertFromApp(event);
    const target = await assertTrusted(filePath, canCreateFile);
    return createdOrExists(() => fs.promises.writeFile(target, '', { flag: 'wx' }));
  });

  // Creates one folder; a missing parent fails instead of creating a chain
  ipcMain.handle('create-folder', async (event, dirPath) => {
    assertFromApp(event);
    const target = await assertTrusted(dirPath, canCreateFolder);
    return createdOrExists(() => fs.promises.mkdir(target));
  });
}

module.exports = { DOCUMENT_EXTENSIONS, loadTrust, trustFolder, trustFolderOf, registerFolderIpc };
