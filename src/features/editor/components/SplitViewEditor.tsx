import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { GFM } from '@lezer/markdown';
import { EditorView } from '@codemirror/view';
import { highlightSelectionMatches } from '@codemirror/search';
import { AnimatePresence, m } from 'framer-motion';
import { ImagePlus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useResizeDrag } from '@/lib/useResizeDrag';
import { useActiveContent, useActivePath, useSetActiveContent, useTabsStore } from '@/features/tabs';
import { SPLIT_RATIO, selectAutoPairs, useSettingsStore } from '@/stores/settingsStore';
import { useUiStore } from '@/stores/uiStore';
import { useAppStore } from '@/stores/appStore';
import { MarkdownPreview } from './MarkdownPreview';
import { StartPanel } from './StartPanel';
import { codemirrorSearchEngine, findHighlights } from '@/features/find-replace';
import { useImageDrop } from '@/features/image-drop';
import { useSyncScroll } from '@/features/sync-scroll';
import { markloomEditorTheme, markloomHighlight } from '../codemirror/theme';
import { markdownKeymap, editingKeymap, linkUrlStep, runMarkdownAction, insertSnippet } from '../codemirror/commands';
import { tableKeymap } from '../codemirror/table';
import { useLineRequest } from '../codemirror/useLineRequest';
import { useEditorFocusRequest } from '../hooks/useEditorFocusRequest';
import { diagramErrorLines, diagramErrorTheme, setDiagramErrorLines } from '../codemirror/diagramErrors';
import type { EditorCommands, FormatState } from '../types';
import { formatStateReporter, selectedSource, selectionReporter, sourceFormatState } from '../codemirror/formatState';
import { setSelectedText } from '@/features/word-count';
import { codeSpellcheck } from '../codemirror/codeSpellcheck';
import { focusEditing } from '../codemirror/focus';
import { usePreservedEditorState } from '../codemirror/documentStates';
import { htmlHasText, htmlPaste } from '../codemirror/htmlPaste';
import { curlyQuoteTyping, emojiCompletion, markdownPairs } from '../codemirror/smartTyping';

interface SplitViewEditorProps {
  onCommands: (commands: EditorCommands | null) => void;
  onFormatState: (state: FormatState) => void;
}

// The platform spell checker underlines mistakes (English, Greek, whatever the OS has)
const sourceAttributes = EditorView.contentAttributes.of({
  'aria-label': 'Markdown source',
  'aria-describedby': 'editor-tab-hint',
  spellcheck: 'true',
  autocorrect: 'off',
  autocapitalize: 'off',
});

// Kept stable: @uiw/react-codemirror reconfigures the whole editor whenever this object changes
const basicSetupFor = (lineNumbers: boolean, autoPairs: boolean) => ({
  lineNumbers,
  highlightActiveLineGutter: true,
  highlightActiveLine: true,
  foldGutter: false,
  dropCursor: true,
  allowMultipleSelections: true,
  indentOnInput: true,
  bracketMatching: true,
  // "Close brackets as you type"; markdownPairs limits both to ()[]{}
  closeBrackets: autoPairs,
  closeBracketsKeymap: autoPairs,
  autocompletion: false,
  // emojiCompletion binds its own keys; this one's Ctrl-Space and Mac Alt-i / Alt-` would be swallowed
  completionKeymap: false,
  rectangularSelection: true,
  crosshairCursor: false,
  highlightSelectionMatches: false,
  searchKeymap: false,
  // editingKeymap stands in for it, without the Mod-/ comment toggle (Keyboard shortcuts)
  defaultKeymap: false,
  // Its Mod-Shift-m (lint panel) would swallow the Markdown / Rich text toggle
  lintKeymap: false,
});

export function SplitViewEditor({ onCommands, onFormatState }: SplitViewEditorProps) {
  const content = useActiveContent();
  const setContent = useSetActiveContent();
  const activeFilePath = useActivePath();
  const splitRatio = useSettingsStore((s) => s.splitRatio);
  const setSplitRatio = useSettingsStore((s) => s.setSplitRatio);
  const wordWrap = useSettingsStore((s) => s.editor.wordWrap);
  const lineNumbers = useSettingsStore((s) => s.editor.lineNumbers);
  const autoPairs = useSettingsStore(selectAutoPairs);
  // Focus mode shows the source alone
  const focusMode = useAppStore((s) => s.focusMode);
  const basicSetup = useMemo(() => basicSetupFor(lineNumbers, autoPairs), [lineNumbers, autoPairs]);
  const [view, setView] = useState<EditorView | null>(null);
  // Reopen with the text, selection and undo history this document had when it was last shown
  const initialState = usePreservedEditorState(content, view);
  const containerRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewContentRef = useRef<HTMLElement>(null);

  const isBlank = !activeFilePath && content === '';

  const extensions = useMemo(
    () => [
      // GFM only: the preview renders tables, task lists, strikethrough and autolinks, but not
      // the sub/superscript and emoji that markdownLanguage would add
      markdown({ extensions: GFM }),
      markloomEditorTheme,
      markloomHighlight,
      markdownKeymap,
      linkUrlStep,
      tableKeymap,
      editingKeymap,
      htmlPaste,
      markdownPairs,
      curlyQuoteTyping,
      emojiCompletion,
      highlightSelectionMatches(),
      sourceAttributes,
      diagramErrorLines,
      codeSpellcheck,
      focusEditing,
      findHighlights,
      diagramErrorTheme,
      formatStateReporter(onFormatState),
      selectionReporter(setSelectedText),
      ...(wordWrap ? [EditorView.lineWrapping] : []),
    ],
    [wordWrap, onFormatState]
  );

  // A selection in this editor means nothing once it is gone (mode or tab switch)
  useEffect(() => () => setSelectedText(''), []);

  // Expose formatting commands to the shared toolbar
  useEffect(() => {
    if (!view) return;
    onCommands({
      run: (action) => runMarkdownAction(view, action),
      search: codemirrorSearchEngine(view),
      insert: (text) => insertSnippet(view, text),
      focus: () => view.focus(),
      // CodeMirror's onChange already wrote every edit
      flush: () => {},
      selectionMarkdown: () => selectedSource(view.state),
    });
    // The view may open with a restored caret (inside a table, say) before any update reports it
    onFormatState(sourceFormatState(view.state));

    return () => onCommands(null);
  }, [view, onCommands, onFormatState]);

  useSyncScroll({ editorView: view, previewRef, previewContentRef, previewReady: !isBlank && !focusMode });

  // The preview's "Show line N" goes through the same request as Export's "Show"
  const showLine = useCallback((line: number) => {
    const { activeTabId } = useTabsStore.getState();

    if (activeTabId) useUiStore.getState().navigateToLine(activeTabId, line);
  }, []);

  // Stable per view, because the preview re-renders its diagrams whenever this changes
  const markDiagramErrors = useCallback(
    (lines: number[]) => {
      view?.dispatch({ effects: setDiagramErrorLines.of(lines) });
    },
    [view]
  );

  useLineRequest(view);
  useEditorFocusRequest(view);

  const resize = useResizeDrag({
    stored: splitRatio,
    bounds: SPLIT_RATIO,
    step: 2,
    shiftStep: 10,
    anchorRef: containerRef,
    toValue: (x, rect) => ((x - rect.left) / rect.width) * 100,
    commit: setSplitRatio,
  });

  const { isDragging, handleDragEnter, handleDragLeave, handleDragOver, handleDrop, handlePaste } = useImageDrop({
    onInsert: (imageMarkdown) => {
      if (view) insertSnippet(view, imageMarkdown);
    },
  });

  return (
    <div className="h-full flex flex-col">
      {/* Tab indents (or moves between table cells) inside the editor; tell keyboard users how to move on */}
      <p id="editor-tab-hint" className="sr-only">
        Tab inserts indentation, or moves to the next cell in a table. To move focus out of the editor, press Escape, then Tab.
      </p>

      <div ref={containerRef} className="flex-1 flex overflow-hidden">
        {/* Source pane */}
        <div
          className="h-full overflow-hidden bg-canvas relative"
          style={{ width: focusMode ? '100%' : `${resize.value}%` }}
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onPaste={(e) => {
            // Word and Excel put a picture of the selection beside its HTML; htmlPaste takes the text
            if (!htmlHasText(e.clipboardData.getData('text/html'))) void handlePaste(e);
          }}
        >
          <AnimatePresence>
            {isDragging && (
              <m.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className={cn(
                  'absolute inset-2 z-50 flex items-center justify-center rounded-lg',
                  'bg-accent-muted/80 border-2 border-dashed border-accent-primary'
                )}
              >
                <div className="flex flex-col items-center gap-2 text-accent-hover">
                  <ImagePlus className="w-10 h-10" />
                  <span className="text-base font-medium">Drop to insert image</span>
                  <span className="text-sm text-text-secondary">PNG, JPG, GIF, WebP or SVG</span>
                </div>
              </m.div>
            )}
          </AnimatePresence>
          <CodeMirror
            value={content}
            onChange={setContent}
            onCreateEditor={setView}
            initialState={initialState}
            extensions={extensions}
            /* The library's light theme paints #fff over markloomEditorTheme, and its dark one is oneDark */
            theme="none"
            autoFocus={isBlank}
            placeholder="Start writing in Markdown…"
            className="h-full"
            basicSetup={basicSetup}
          />
        </div>

        {!focusMode && (
          <>
            {/* Resize handle */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize source and preview"
              aria-valuenow={Math.round(resize.value)}
              aria-valuemin={SPLIT_RATIO.min}
              aria-valuemax={SPLIT_RATIO.max}
              tabIndex={0}
              onPointerDown={resize.onPointerDown}
              onKeyDown={resize.onKeyDown}
              onDoubleClick={resize.onDoubleClick}
              className={cn(
                'relative w-px shrink-0 bg-rule cursor-col-resize outline-hidden touch-none',
                'before:absolute before:inset-y-0 before:-left-1.5 before:-right-1.5 before:content-[""]',
                'hover:bg-accent-primary focus-visible:bg-accent-primary transition-colors'
              )}
            />

            {/* Preview pane */}
            <div className="h-full overflow-hidden bg-canvas" style={{ width: `${100 - resize.value}%` }}>
              {isBlank ? (
                <div className="h-full overflow-auto flex items-center justify-center p-8 bg-panel">
                  <StartPanel writeHint="Type Markdown in the left pane; the formatted document appears here as you write." />
                </div>
              ) : (
                <MarkdownPreview
                  content={content}
                  surfaceRef={previewRef}
                  contentRef={previewContentRef}
                  onShowLine={showLine}
                  onDiagramErrors={markDiagramErrors}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
