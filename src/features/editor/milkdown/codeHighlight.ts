// Syntax colours in rich-text code blocks: the preview's highlight.js runs, laid over the text as
// inline decorations, so the editable DOM and the document are never touched. Code shows plain
// until the grammars load (this plugin asks for them), then a full pass colours it in.
import { $prose } from '@milkdown/kit/utils';
import { Plugin, PluginKey, type Transaction } from '@milkdown/kit/prose/state';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { AttrStep } from '@milkdown/kit/prose/transform';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { highlightTokens, isHighlighterReady, onHighlighterReady, type HighlightToken } from '@/features/syntax-highlight';
import { fenceLanguage } from '@/lib/markdown';
import { findMatchEdges, setsFindHighlights } from './search';

interface HighlightState {
  decorations: DecorationSet;
  /** Scope spans (one per run piece and scope level) in the whole document */
  decorationCount: number;
  /** Mapped rather than recomputed: a catch-up pass is due */
  stale: boolean;
  /** Built before the grammars loaded, so every block is plain */
  plain: boolean;
}

const codeHighlightKey = new PluginKey<HighlightState>('markloom-code-highlight');

// Nodes are immutable, so a block's runs hold until its text or language changes
const tokenCache = new WeakMap<ProseNode, HighlightToken[]>();

function blockTokens(node: ProseNode): HighlightToken[] {
  const cached = tokenCache.get(node);

  if (cached) return cached;

  const tokens = highlightTokens(node.textContent, fenceLanguage(node.attrs.language));

  // Before the grammars load every block is plain; don't remember that
  if (isHighlighterReady()) tokenCache.set(node, tokens);

  return tokens;
}

// Above this many decorations in the document, re-colouring on every keystroke lags (highlight.js over a
// large block, then the browser restyling thousands of spans): edits map the colours they have,
// and a full pass catches up once typing pauses.
const DEFER_ABOVE_DECORATIONS = 2000;

const CATCH_UP_DELAY_MS = 150;

// Every full pass shows as this User Timing measure (DevTools Performance > Timings; the e2e
// tests count them). Only the latest entry is kept, so the timeline buffer doesn't grow.
const PASS_MEASURE = 'markloom:code-highlight';

const PASS_START = 'markloom:code-highlight-start';

/** Index of the first edge after `position` in the ascending `edges` */
function firstEdgeAfter(edges: number[], position: number): number {
  let low = 0;
  let high = edges.length;

  while (low < high) {
    const middle = (low + high) >> 1;

    if (edges[middle] <= position) low = middle + 1;
    else high = middle;
  }

  return low;
}

/**
 * One run's scope spans, cut at every find-match edge inside it (#277). ProseMirror splits a run
 * that a match partly overlaps by itself, but it puts the pieces of the run's levels back in
 * reverse order: after the cut the outer scope would wrap closest to the text and its colour win.
 */
function runDecorations(from: number, to: number, scopes: string[], edges: number[]): Decoration[] {
  const decorations: Decoration[] = [];
  let pieceFrom = from;

  for (let edge = firstEdgeAfter(edges, from); pieceFrom < to; edge++) {
    const pieceTo = edge < edges.length && edges[edge] < to ? edges[edge] : to;

    // Two matches side by side share an edge
    if (pieceTo === pieceFrom) continue;

    // One span per scope, as the preview nests them, so the inner scope's colour wins and
    // descendant rules (`.hljs-meta .hljs-keyword`) match. Every level of a piece covers the
    // same range, and ProseMirror wraps text in same-range decorations in array order, the first
    // closest to the text: so the innermost scope goes first.
    for (let level = scopes.length - 1; level >= 0; level--) {
      decorations.push(Decoration.inline(pieceFrom, pieceTo, { nodeName: 'span', class: scopes[level] }));
    }

    pieceFrom = pieceTo;
  }

  return decorations;
}

/**
 * Every code block's runs as one set, cut at the find-match `edges` (ascending). Built afresh:
 * only a changed block runs highlight.js again (the others come from the cache), and a fresh set
 * is far cheaper than removing and re-adding a large block's decorations in the old one.
 *
 * The search plugin comes first, so where a match and a piece cover the same range the match's
 * span sits innermost, inside the scope spans: the token keeps its colour under the match.
 */
function fullPass(doc: ProseNode, edges: number[]): HighlightState {
  performance.mark(PASS_START);

  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    // Code blocks sit among blocks, never inside inline content
    if (node.type.name !== 'code_block') return !node.isTextblock;

    for (const token of blockTokens(node)) {
      decorations.push(...runDecorations(pos + 1 + token.from, pos + 1 + token.to, token.scopes, edges));
    }

    return false;
  });

  const state: HighlightState = {
    decorations: DecorationSet.create(doc, decorations),
    decorationCount: decorations.length,
    stale: false,
    plain: !isHighlighterReady(),
  };

  performance.clearMeasures(PASS_MEASURE);
  performance.measure(PASS_MEASURE, PASS_START);
  performance.clearMarks(PASS_START);

  return state;
}

function hasCodeBlock(doc: ProseNode, from: number, to: number): boolean {
  let found = false;

  doc.nodesBetween(from, to, (node) => {
    if (found) return false;

    if (node.type.name === 'code_block') found = true;

    return !found && !node.isTextblock;
  });

  return found;
}

/**
 * Whether a step of the transaction changes a code block's text or language. Steps with an
 * empty map (marks, attributes) change no text, and code blocks take no marks; a language
 * change is an attribute step, so it is checked on its own.
 */
function touchesCodeBlock(tr: Transaction): boolean {
  return tr.steps.some((step, index) => {
    const before = tr.docs[index];

    if (step instanceof AttrStep) return before.nodeAt(step.pos)?.type.name === 'code_block';

    const after = index + 1 < tr.docs.length ? tr.docs[index + 1] : tr.doc;
    let touched = false;

    step.getMap().forEach((oldStart, oldEnd, newStart, newEnd) => {
      if (touched) return;

      touched = hasCodeBlock(before, oldStart, oldEnd) || hasCodeBlock(after, newStart, newEnd);
    });

    return touched;
  });
}

function sameEdges(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((edge, index) => edge === b[index]);
}

// Reads the find matches from the search plugin's state in the new state, which the search plugin
// has already mapped through the transaction: so it must come after searchPlugin in the editor.
export const codeHighlight = $prose(
  () =>
    new Plugin<HighlightState>({
      key: codeHighlightKey,
      state: {
        init: (_config, state) => fullPass(state.doc, []),
        apply: (tr, previous, oldState, newState) => {
          // Grammars arrived, or the deferred catch-up
          if (tr.getMeta(codeHighlightKey)) return fullPass(tr.doc, findMatchEdges(newState));

          if (setsFindHighlights(tr)) {
            const edges = findMatchEdges(newState);

            // Find next/previous and the recount after an edit move only the current match: the
            // runs are cut at the same edges (a catch-up still due stays due)
            if (!tr.docChanged && sameEdges(edges, findMatchEdges(oldState))) return previous;

            return fullPass(tr.doc, edges);
          }

          if (!tr.docChanged) return previous;

          const mapped = (stale: boolean): HighlightState => ({
            decorations: previous.decorations.map(tr.mapping, tr.doc),
            decorationCount: previous.decorationCount,
            stale,
            plain: previous.plain,
          });

          // No code changed: the colours only move (a catch-up still due stays due)
          if (!touchesCodeBlock(tr)) return mapped(previous.stale);

          if (previous.decorationCount <= DEFER_ABOVE_DECORATIONS) return fullPass(tr.doc, findMatchEdges(newState));

          return mapped(true);
        },
      },
      props: {
        decorations: (state) => codeHighlightKey.getState(state)?.decorations,
      },
      view: (view) => {
        const refresh = () => view.dispatch(view.state.tr.setMeta(codeHighlightKey, true));
        let timer: number | undefined;
        // Milkdown makes the state, then the view a few steps later: grammars that arrived in
        // between found no view to redraw, so what counts is whether the state was coloured (#219)
        const stopWaiting = codeHighlightKey.getState(view.state)?.plain ? onHighlighterReady(refresh) : () => {};

        return {
          update: () => {
            if (!codeHighlightKey.getState(view.state)?.stale) return;

            window.clearTimeout(timer);
            timer = window.setTimeout(refresh, CATCH_UP_DELAY_MS);
          },
          destroy: () => {
            window.clearTimeout(timer);
            stopWaiting();
          },
        };
      },
    })
);
