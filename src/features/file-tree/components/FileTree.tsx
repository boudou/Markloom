import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { FolderOpen, RefreshCw, AlertCircle, FilePlus, FolderPlus } from 'lucide-react';
import { m } from 'framer-motion';
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  IconButton,
  Input,
  Modal,
  ModalFooter,
  Tooltip,
} from '@/components/ui';
import { useFileTreeStore } from '../stores/fileTreeStore';
import { useAppStore } from '@/stores/appStore';
import {
  readDirectory,
  isFileSystemSupported,
  isDesktopPath,
  documentName,
  createEntry,
  documentFileName,
  entryNameProblem,
  renameBlocker,
  type EntryKind,
} from '../api/fileSystem';
import { deleteDocumentPath, openFolder, openPath, renameDocumentPath } from '@/lib/documentActions';
import { dirname } from '@/lib/documentPath';
import { notify } from '@/stores/uiStore';
import { TreeNode } from './TreeNode';
import type { DeleteRequest } from './DeleteEntryDialog';
import { cn, errorMessage } from '@/lib/utils';

// Each read of the open folder takes the next number; only the latest may change the tree or report an error.
// Kept outside the component so a read from before the sidebar remounted the tree is still superseded.
let latestLoad = 0;

// The confirmation loads when the first delete is asked for
const DeleteEntryDialog = lazy(() => import('./DeleteEntryDialog').then((m) => ({ default: m.DeleteEntryDialog })));

// The drag data type of a tree row: no text/plain, so an editor the row is dropped on inserts nothing
const TREE_PATH_TYPE = 'application/x-markloom-path';

// Module-level, so the memo'd TreeNodes get the same callback on every render
function openFromTree(path: string): void {
  void openPath(path);
}

/** A name the dialog asks for: a new file or folder in `folder`, or a new name for the entry at `path` */
type NameRequest =
  | { action: 'create'; folder: string; kind: EntryKind }
  | { action: 'rename'; path: string; kind: EntryKind };

/** The tree entry under the context menu, or under the F2 or Delete key */
interface TreeTarget {
  path: string;
  kind: EntryKind;
  /** On the entry's own row, not on one of a folder's notes (Empty folder, Couldn't read) */
  onRow: boolean;
}

/** The entry `target` is in, or null for the empty space below the rows (the open folder's top level) */
function treeTargetAt(target: EventTarget): TreeTarget | null {
  if (!(target instanceof Element)) return null;

  const node = target.closest<HTMLElement>('[data-path]');
  const path = node?.dataset.path;

  if (!path) return null;

  const row = node.querySelector(':scope > button');

  return { path, kind: node.dataset.directory === undefined ? 'file' : 'folder', onRow: !!row?.contains(target) };
}

/** Where a menu opened on `target` creates entries: inside a folder (its row or one of its notes), beside a file */
function createFolderOf(target: TreeTarget): string {
  return target.kind === 'folder' ? target.path : dirname(target.path);
}

/** The text after the name's last dot, or 'md' when it has none */
function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');

  return dot > 0 ? name.slice(dot + 1) : 'md';
}

/** The entry name the dialog's text gives: a file keeps a document extension (a renamed one keeps its own) */
function entryNameFor(request: NameRequest, rawName: string): string {
  if (request.kind === 'folder') return rawName.trim();

  return request.action === 'rename'
    ? documentFileName(rawName, extensionOf(documentName(request.path)))
    : documentFileName(rawName);
}

export function FileTree() {
  const nodes = useFileTreeStore((s) => s.nodes);
  const rootId = useFileTreeStore((s) => s.rootId);
  const nodesRoot = useFileTreeStore((s) => s.nodesRoot);
  const isLoading = useFileTreeStore((s) => s.isLoading);
  const dropTarget = useFileTreeStore((s) => s.dropTarget);
  const setNodes = useFileTreeStore((s) => s.setNodes);
  const setLoading = useFileTreeStore((s) => s.setLoading);
  const rootPath = useAppStore((s) => s.rootPath);

  const isSupported = isFileSystemSupported();
  // The open folder's path is its bare name and every other path has a slash, so the two never collide
  const isRootDropTarget = !!rootPath && dropTarget === rootPath;

  const loadDirectory = useCallback(
    async (path: string, root: number) => {
      const load = ++latestLoad;
      // A newer read (Refresh, or another folder opening) owns the tree and the spinner
      const superseded = () => load !== latestLoad || useFileTreeStore.getState().rootId !== root;

      setLoading(true);

      try {
        const read = await readDirectory(path);

        if (superseded()) return;
        setNodes(read, root);
      } catch (error) {
        if (superseded()) return;

        // A failed Refresh keeps the tree; a folder that failed to open shows none (openRoot already cleared it)
        notify({
          tone: 'error',
          title: `Couldn't read ${documentName(path)}`,
          detail: errorMessage(error),
        });
      }

      setLoading(false);
    },
    [setNodes, setLoading]
  );

  // Reads the folder only when the store doesn't hold it yet, so the tree (and its expanded folders)
  // survives the sidebar switching to Outline and back; Refresh is the way to re-read it
  useEffect(() => {
    if (rootPath && nodesRoot !== rootId) {
      void loadDirectory(rootPath, rootId);
    }
  }, [rootPath, rootId, nodesRoot, loadDirectory]);

  const handleRefresh = useCallback(() => {
    if (rootPath) {
      void loadDirectory(rootPath, rootId);
    }
  }, [rootPath, rootId, loadDirectory]);

  const [naming, setNaming] = useState<NameRequest | null>(null);
  const requestCreate = useCallback((folder: string, kind: EntryKind) => setNaming({ action: 'create', folder, kind }), []);

  const [menuTarget, setMenuTarget] = useState<TreeTarget | null>(null);

  // Runs before Radix opens the menu; it must not preventDefault, or the menu stays shut
  const recordMenuTarget = (event: React.SyntheticEvent) => setMenuTarget(treeTargetAt(event.target));

  // The trigger is disabled without an open folder, so one of the two is set whenever an item runs
  const createFromMenu = (kind: EntryKind) => {
    const folder = menuTarget ? createFolderOf(menuTarget) : rootPath;

    if (folder) requestCreate(folder, kind);
  };

  const [deleting, setDeleting] = useState<DeleteRequest | null>(null);

  // A row's own actions; the desktop bridge has no rename or delete yet, so its rows offer none.
  // A row that can't be renamed here says why.
  const rowTarget = menuTarget?.onRow && !isDesktopPath(menuTarget.path) ? menuTarget : null;
  const renameReason = rowTarget ? renameBlocker(rowTarget.path, rowTarget.kind) : null;

  // F2 renames and Delete deletes a focused row, like a file manager; local keys of the tree, so they aren't
  // in the shortcut table. Only the plain keys: Shift+Delete skips the recycle bin elsewhere, which means nothing here.
  const rowKey = (event: React.KeyboardEvent) => {
    if ((event.key !== 'F2' && event.key !== 'Delete') || !rootPath) return;

    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;

    const target = treeTargetAt(event.target);

    if (!target?.onRow || isDesktopPath(target.path)) return;

    event.preventDefault();

    if (event.key === 'Delete') {
      setDeleting({ path: target.path, kind: target.kind });

      return;
    }

    const reason = renameBlocker(target.path, target.kind);

    if (reason) notify({ tone: 'info', title: reason });
    else setNaming({ action: 'rename', path: target.path, kind: target.kind });
  };

  // Shows a changed folder again: the open folder is read anew, a folder inside it reloads its children
  const showChanged = useCallback(
    (folder: string, root: number) => {
      if (folder === useAppStore.getState().rootPath) {
        void loadDirectory(folder, root);
      } else {
        useFileTreeStore.getState().reloadFolder(folder);
      }
    },
    [loadDirectory]
  );

  // Creates the entry, shows it in the tree and opens a new file. Returns the message to show, or null on success.
  const createInFolder = useCallback(
    async (folder: string, kind: EntryKind, name: string): Promise<string | null> => {
      const root = useFileTreeStore.getState().rootId;
      const path = `${folder}/${name}`;
      let result: 'created' | 'exists';

      try {
        result = await createEntry(path, kind);
      } catch (error) {
        return `Couldn't create ${name}: ${errorMessage(error)}`;
      }

      if (result === 'exists') return `${name} already exists in ${documentName(folder)}`;

      // Another folder opened meanwhile: its tree has nothing to show
      if (useFileTreeStore.getState().rootId !== root) return null;

      showChanged(folder, root);

      if (kind === 'file') {
        useFileTreeStore.getState().setSelected(path);
        void openPath(path);
      }

      return null;
    },
    [showChanged]
  );

  // Renames the entry, moves its open tabs and shows it in the tree. Returns the message to show, or null on success.
  const renameInFolder = useCallback(
    async (path: string, kind: EntryKind, name: string): Promise<string | null> => {
      const oldName = documentName(path);

      if (name === oldName) return null;

      const root = useFileTreeStore.getState().rootId;
      const folder = dirname(path);
      const to = `${folder}/${name}`;
      let result: 'renamed' | 'exists';

      try {
        result = await renameDocumentPath(path, to, kind);
      } catch (error) {
        return `Couldn't rename ${oldName}: ${errorMessage(error)}`;
      }

      if (result === 'exists') return `${name} already exists in ${documentName(folder)}`;

      if (useFileTreeStore.getState().rootId !== root) return null;

      showChanged(folder, root);
      useFileTreeStore.getState().setSelected(to);

      return null;
    },
    [showChanged]
  );

  const submitName = useCallback(
    (request: NameRequest, rawName: string): Promise<string | null> => {
      const name = entryNameFor(request, rawName);

      return request.action === 'create'
        ? createInFolder(request.folder, request.kind, name)
        : renameInFolder(request.path, request.kind, name);
    },
    [createInFolder, renameInFolder]
  );

  const closeDialog = useCallback(() => setNaming(null), []);

  // Deletes the entry, says what happened to its open tabs and shows its folder again; never rejects
  const deleteFromTree = useCallback(
    async ({ path, kind }: DeleteRequest) => {
      const root = useFileTreeStore.getState().rootId;
      const name = documentName(path);
      let left: number;

      try {
        left = await deleteDocumentPath(path, kind);
      } catch (error) {
        notify({ tone: 'error', title: `Couldn't delete ${name}`, detail: errorMessage(error) });

        return;
      }

      notify(
        left === 0
          ? { tone: 'success', title: `Deleted ${name}` }
          : {
              tone: 'info',
              title: `Deleted ${name}`,
              detail:
                left === 1
                  ? 'Its open tab keeps the text, unsaved. Save it to keep a copy.'
                  : `${left} open tabs keep their text, unsaved. Save them to keep copies.`,
            }
      );

      // Another folder opened meanwhile: its tree has nothing to show
      if (useFileTreeStore.getState().rootId === root) showChanged(dirname(path), root);
    },
    [showChanged]
  );

  const closeDelete = useCallback(() => setDeleting(null), []);

  // Moves a dragged file into `folder`, moves its open tabs and shows both folders again; never rejects
  const moveInTree = useCallback(
    async (from: string, folder: string) => {
      const root = useFileTreeStore.getState().rootId;
      const name = documentName(from);
      const to = `${folder}/${name}`;
      let result: 'renamed' | 'exists';

      try {
        result = await renameDocumentPath(from, to, 'file');
      } catch (error) {
        notify({ tone: 'error', title: `Couldn't move ${name}`, detail: errorMessage(error) });

        return;
      }

      if (result === 'exists') {
        notify({ tone: 'error', title: `Couldn't move ${name}`, detail: `${name} already exists in ${documentName(folder)}` });

        return;
      }

      notify({ tone: 'success', title: `Moved ${name} to ${documentName(folder)}` });

      // Another folder opened meanwhile: its tree has nothing to show
      if (useFileTreeStore.getState().rootId !== root) return;

      showChanged(dirname(from), root);
      showChanged(folder, root);
      useFileTreeStore.getState().setSelected(to);
    },
    [showChanged]
  );

  // The file row being dragged. Drag data can't be read during dragover, and a drag from the OS or another
  // window must not be accepted, so the tree keeps its own.
  const dragged = useRef<string | null>(null);

  // Highlights the folder a drop would move into; dragover fires every few milliseconds, so only changes are stored
  const showDropTarget = (folder: string | null) => {
    const store = useFileTreeStore.getState();

    if (store.dropTarget !== folder) store.setDropTarget(folder);
  };

  const startDrag = (event: React.DragEvent) => {
    const target = treeTargetAt(event.target);

    if (!target?.onRow || target.kind !== 'file' || renameBlocker(target.path, 'file') !== null) {
      event.preventDefault();

      return;
    }

    dragged.current = target.path;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(TREE_PATH_TYPE, target.path);
  };

  const endDrag = () => {
    dragged.current = null;
    showDropTarget(null);
  };

  // A row gives its folder (a file row the folder it is in), the empty space below the rows the top level.
  // The file's own folder is refused: the event isn't prevented, so the cursor shows no-drop. Serves dragenter
  // too, which picks the drop target, and dragover, which keeps it.
  const dragOver = (event: React.DragEvent) => {
    const from = dragged.current;

    if (!from || !rootPath) return;

    const target = treeTargetAt(event.target);
    const folder = target ? createFolderOf(target) : rootPath;

    if (folder === dirname(from)) {
      showDropTarget(null);

      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    showDropTarget(folder);
  };

  // Moving between rows fires dragleave too: only leaving the tree clears the highlight
  const dragLeave = (event: React.DragEvent) => {
    if (!dragged.current) return;

    const into = event.relatedTarget;

    if (!(into instanceof Node && event.currentTarget.contains(into))) showDropTarget(null);
  };

  const drop = (event: React.DragEvent) => {
    const from = dragged.current;
    const folder = useFileTreeStore.getState().dropTarget;

    endDrag();

    if (!from || !folder) return;

    event.preventDefault();
    void moveInTree(from, folder);
  };

  // Show browser compatibility warning
  if (!isSupported) {
    return (
      <div className="h-full flex flex-col bg-panel">
        <div className="flex items-center justify-between px-3 py-2 border-b border-rule/50">
          <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Explorer
          </span>
        </div>
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="text-center">
            <AlertCircle className="w-10 h-10 text-warning mx-auto mb-3" />
            <p className="text-sm text-text-secondary mb-2">Browser not supported</p>
            <p className="text-xs text-text-muted">
              Please use Chrome, Edge, or another Chromium-based browser for full file system access.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-panel">
      {/* Header */}
      <div className="h-8 flex items-center justify-between gap-2 pl-4 pr-1.5 border-b border-rule">
        <h2 className="min-w-0 truncate text-xs font-medium text-text-secondary" title={rootPath ?? undefined}>
          {rootPath ? documentName(rootPath) : 'Files'}
        </h2>
        <div className="flex items-center gap-0.5 shrink-0">
          {rootPath && (
            <>
              <Tooltip content="New file">
                <IconButton variant="ghost" size="sm" onClick={() => requestCreate(rootPath, 'file')}>
                  <FilePlus className="w-4 h-4" />
                </IconButton>
              </Tooltip>
              <Tooltip content="New folder">
                <IconButton variant="ghost" size="sm" onClick={() => requestCreate(rootPath, 'folder')}>
                  <FolderPlus className="w-4 h-4" />
                </IconButton>
              </Tooltip>
            </>
          )}
          <Tooltip content="Open another folder">
            <IconButton variant="ghost" size="sm" onClick={() => void openFolder()}>
              <FolderOpen className="w-4 h-4" />
            </IconButton>
          </Tooltip>
          {rootPath && (
            <Tooltip content="Refresh">
              <IconButton variant="ghost" size="sm" onClick={handleRefresh}>
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              </IconButton>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Tree content: one context menu for every row and the empty space below them */}
      <ContextMenu>
        <ContextMenuTrigger
          asChild
          disabled={!rootPath}
          onContextMenu={recordMenuTarget}
          // A touch long-press opens the menu without a contextmenu event; a mouse click must not re-render the tree
          onPointerDown={(event) => {
            if (event.pointerType !== 'mouse') recordMenuTarget(event);
          }}
        >
          <div
            className={cn('flex-1 overflow-auto py-2', isRootDropTarget && 'ring-1 ring-inset ring-accent-primary/60')}
            data-drop-target={isRootDropTarget ? '' : undefined}
            onKeyDown={rowKey}
            onDragStart={startDrag}
            onDragEnd={endDrag}
            onDragEnter={dragOver}
            onDragOver={dragOver}
            onDragLeave={dragLeave}
            onDrop={drop}
          >
            {!rootPath && nodes.length === 0 ? (
              <m.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-col items-center justify-center h-full px-4 text-center"
              >
                <FolderOpen className="w-12 h-12 text-text-muted/50 mb-4" />
                <p className="text-sm text-text-secondary mb-2">No folder open</p>
                <p className="text-xs text-text-muted mb-4">
                  Open a folder to browse your markdown files
                </p>
                <button
                  onClick={() => void openFolder()}
                  className="text-sm text-accent-primary hover:text-accent-hover transition-colors"
                >
                  Open folder
                </button>
              </m.div>
            ) : (
              // Keyed by the open folder: a same-name folder's nodes share paths but must not reuse the old TreeNodes
              <div key={rootId} className="px-1">
                {nodes.map((node) => (
                  <TreeNode
                    key={node.path}
                    node={node}
                    depth={0}
                    onFileSelect={openFromTree}
                  />
                ))}
              </div>
            )}
          </div>
        </ContextMenuTrigger>

        <ContextMenuContent>
          <ContextMenuItem onSelect={() => createFromMenu('file')}>New file…</ContextMenuItem>
          <ContextMenuItem onSelect={() => createFromMenu('folder')}>New folder…</ContextMenuItem>
          {rowTarget && (
            <ContextMenuItem
              disabled={!!renameReason}
              description={renameReason ?? undefined}
              hint="F2"
              onSelect={() => setNaming({ action: 'rename', path: rowTarget.path, kind: rowTarget.kind })}
            >
              Rename…
            </ContextMenuItem>
          )}
          {rowTarget && (
            <ContextMenuItem hint="Del" onSelect={() => setDeleting({ path: rowTarget.path, kind: rowTarget.kind })}>
              Delete…
            </ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>

      <NameDialog request={naming} onClose={closeDialog} onSubmit={submitName} />
      {deleting && (
        <Suspense fallback={null}>
          <DeleteEntryDialog request={deleting} onClose={closeDelete} onConfirm={deleteFromTree} />
        </Suspense>
      )}
    </div>
  );
}

interface NameDialogProps {
  request: NameRequest | null;
  onClose: () => void;
  /** Resolves to the message to show, or null once the entry is created or renamed */
  onSubmit: (request: NameRequest, name: string) => Promise<string | null>;
}

/** Asks for the name of a new file or folder, or the new name of one; stays open with the reason when that fails */
function NameDialog({ request, onClose, onSubmit }: NameDialogProps) {
  const [name, setName] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The last request, so the texts stay put while the dialog animates out
  const [shown, setShown] = useState<NameRequest | null>(null);
  // The rename request whose name was selected on focus; later focus keeps the user's selection
  const selectedFor = useRef<NameRequest | null>(null);

  // Reset while rendering, not in an effect: the field must hold the current name when the dialog focuses it
  if (request && request !== shown) {
    setShown(request);
    setName(request.action === 'rename' ? documentName(request.path) : '');
    setFailure(null);
    setBusy(false);
  }

  const isFile = shown?.kind === 'file';
  const isRename = shown?.action === 'rename';
  const problem = shown ? entryNameProblem(name, shown.kind) : null;
  // An empty field says nothing yet; the submit button stays disabled
  const message = (name.trim() ? problem : null) ?? failure;
  const entryName = isFile && shown && !problem ? entryNameFor(shown, name) : null;

  const submit = async (target: NameRequest) => {
    setBusy(true);
    const result = await onSubmit(target, name);

    setBusy(false);

    if (result === null) onClose();
    else setFailure(result);
  };

  // Selects the name without its extension, so typing replaces just that
  const selectName = (input: HTMLInputElement) => {
    if (!request || request.action !== 'rename' || selectedFor.current === request) return;

    selectedFor.current = request;
    const dot = input.value.lastIndexOf('.');

    input.setSelectionRange(0, request.kind === 'file' && dot > 0 ? dot : input.value.length);
  };

  const title = isRename ? (isFile ? 'Rename file' : 'Rename folder') : isFile ? 'New file' : 'New folder';
  const folder = shown ? (shown.action === 'rename' ? dirname(shown.path) : shown.folder) : null;

  return (
    <Modal
      open={!!request}
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={folder ? `In ${documentName(folder)}` : undefined}
      size="sm"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();

          if (request && !problem && !busy) void submit(request);
        }}
        className="space-y-4"
      >
        <label className="block text-sm">
          <span className="text-text-secondary">Name</span>
          <Input
            data-autofocus
            value={name}
            onFocus={(e) => selectName(e.currentTarget)}
            onChange={(e) => {
              setName(e.target.value);
              setFailure(null);
            }}
            placeholder={isFile ? 'notes.md' : 'drafts'}
            className="mt-1.5"
          />
        </label>
        {entryName && entryName !== name.trim() && (
          <p className="text-xs text-text-muted">
            {isRename ? 'Renames to' : 'Creates'} {entryName}
          </p>
        )}
        {message && (
          <p role="alert" className="text-xs text-error-text">
            {message}
          </p>
        )}
        <ModalFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!!problem || busy}>
            {isRename ? 'Rename' : 'Create'}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
