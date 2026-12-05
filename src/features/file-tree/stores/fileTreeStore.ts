import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { FileNode } from '../types';

interface FileTreeState {
  nodes: FileNode[];
  /**
   * Which opening of a folder this is, bumped by openRoot. Paths start with the folder's name,
   * so this is what tells two folders with the same name apart.
   */
  rootId: number;
  /** The rootId `nodes` were read from; null when they belong to no folder */
  nodesRoot: number | null;
  expandedPaths: Set<string>;
  selectedPath: string | null;
  isLoading: boolean;
  /** The folder a dragged file would drop into: a folder's path, or the root path for the top level */
  dropTarget: string | null;

  // Actions
  setNodes: (nodes: FileNode[], root: number | null) => void;
  /** A folder is opening: gives it a new rootId and drops the previous folder's tree, expanded folders and selection */
  openRoot: () => void;
  toggleExpanded: (path: string) => void;
  setSelected: (path: string | null) => void;
  setLoading: (loading: boolean) => void;
  setDropTarget: (path: string | null) => void;
  updateNode: (path: string, updates: Partial<FileNode>) => void;
  /** Drops a folder's loaded entries and expands it, so its TreeNode reads it again */
  reloadFolder: (path: string) => void;
}

/** The node at `path`, searched depth-first through the loaded folders */
function findNode(nodes: FileNode[], path: string): FileNode | undefined {
  for (const node of nodes) {
    if (node.path === path) return node;

    const found = node.children && findNode(node.children, path);

    if (found) return found;
  }

  return undefined;
}

export const useFileTreeStore = create<FileTreeState>()(
  immer((set) => ({
    nodes: [],
    rootId: 0,
    nodesRoot: null,
    expandedPaths: new Set<string>(),
    selectedPath: null,
    isLoading: false,
    dropTarget: null,

    setNodes: (nodes, root) =>
      set((state) => {
        state.nodes = nodes;
        state.nodesRoot = root;
      }),

    openRoot: () =>
      set((state) => {
        state.rootId += 1;
        state.nodes = [];
        state.isLoading = false;
        state.nodesRoot = null;
        state.expandedPaths = new Set<string>();
        state.selectedPath = null;
        state.dropTarget = null;
      }),

    toggleExpanded: (path) =>
      set((state) => {
        if (state.expandedPaths.has(path)) {
          state.expandedPaths.delete(path);
        } else {
          state.expandedPaths.add(path);
        }
      }),

    setSelected: (path) =>
      set((state) => {
        state.selectedPath = path;
      }),

    setLoading: (loading) =>
      set((state) => {
        state.isLoading = loading;
      }),

    setDropTarget: (path) =>
      set((state) => {
        state.dropTarget = path;
      }),

    updateNode: (path, updates) =>
      set((state) => {
        const node = findNode(state.nodes, path);

        if (node) Object.assign(node, updates);
      }),

    reloadFolder: (path) =>
      set((state) => {
        const node = findNode(state.nodes, path);

        // A folder inside a collapsed one isn't loaded: it is read fresh when its parent expands
        if (node) {
          node.children = undefined;
          node.loadError = undefined;
        }

        state.expandedPaths.add(path);
      }),
  }))
);
