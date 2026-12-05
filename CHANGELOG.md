# Changelog

Notable changes to Markloom. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.12.0] - 2026-12-05

### Added

- **Table editing** (#11):
  - In Markdown mode, `Tab` and `Shift+Tab` move between table cells and tidy the table into padded columns. `Tab` in the last cell adds a row (#308).
  - A **Table menu** in the toolbar, in both editors, inserts and deletes rows and columns and aligns a column (#309, #310).
  - **Format table** tidies a table in Markdown mode.
  - Table commands appear in the command palette only while the caret is in a table.
- **Rename, Delete and move in the file tree**, for a folder opened with Open folder (#15):
  - **Rename** a file with `F2` or the context menu (#283).
  - **Delete** a file or a folder with the `Delete` key or the menu, after a confirmation. Deleting is permanent, because the browser gives no recycle bin (#285).
  - **Drag** a file onto a folder to move it (#284).
  - Open tabs follow a renamed or moved file.
- **Emoji shortcodes** in Markdown mode: type `:` and a name, such as `:tada`, to pick an emoji from a list. They can be turned off in Settings (#286).

### Changed

- Word goals belong to their folder, not to the folder's name, so two folders with the same name no longer share a goal (#302). Settings move to version 2: after updating, an older version of Markloom can't read the moved word goals.

### Fixed

- Typing `![alt](src)` in rich text makes an image (#299).
- The first key after clicking into rich text acts where you clicked, not at the previous selection (#296).
- Save As into the open folder keeps the document in that folder (web) (#288).
- Disk-change checks stay right across overlapping saves and Save As, and a reopened "changed on disk" dialog no longer opens in compare view (#290).
- Rich text keeps lazy footnote continuation lines, and two edited neighbouring footnotes, exactly as written (#297).
- `Shift+Ctrl+Home` and `Shift+Ctrl+End` keep a selected block, such as an image, selected when there's nowhere to go (#275).
- Typing and stepping through find matches in rich text no longer recolour every code block, which keeps long documents responsive (#276, #295).
- Raw HTML in a document can no longer make the app typeset math (#303).
- A correction to 0.11.0's notes: only `()`, `[]` and `{}` close as you type, not quotes.

## [0.11.0] - 2026-11-11

### Added

- **Paste as Markdown**: content pasted from a web page, Word or Google Docs arrives as Markdown, with headings, emphasis, links, lists and tables. A Word or Excel paste no longer adds a picture of the selection. `Ctrl+Shift+V` still pastes plain text (#7).
- **Reload when changed on disk**: when another program changes an open file, a document with no unsaved changes reloads, and one with unsaved changes asks you to reload, keep your version or compare the two. Saving over a file that changed on disk asks first (#16).
- **New file and New folder** in the file tree, from the Files header or a row's context menu. A name without an extension gets `.md`, and an existing file is never overwritten (#15).
- **Close brackets as you type** in both editors: an opening bracket or quote gets its closer, wraps a selection, and Backspace removes an empty pair. **Curly quotes as you type** is an option in Settings, off by default (#12).
- A sample document, "A tour of Markloom": on the start screen and at `?sample` in the address, it shows diagrams, callouts, math and exports in a file you can edit
- A website: a landing page, guides and the user manual as pages search engines can read

### Changed

- The web version moved to [boudou.github.io/Markloom/app/](https://boudou.github.io/Markloom/app/). An app installed from the old address still opens and sends you to the new one; install it again to get offline use and "Open with" back
- The User manual link now opens the website's copy of the manual

### Fixed

- A find match inside coloured code in rich text keeps the code's colours (#277).
- Images in the preview and in rich text load again after Save As or a move: an image the new folder has shows, and one it lacks shows the missing-image box (#273).
- In rich text (#220):
  - `Ctrl+Backspace` at the start of a callout shows its marker instead of deleting it unseen.
  - Editing one of two footnote definitions on adjacent lines leaves the other exactly as written.
  - Enter on a just-clicked HTML block, and `$$` then Enter right after a click, act where you clicked.

## [0.10.0] - 2026-11-04

### Added

- Rich text colours code blocks the same way the preview does, and keeps colouring as you type (#212).
- Settings changed in one tab or window, such as the theme, reach the others straight away, without a reload (#239).

### Changed

- Mermaid 12. Diagrams keep their familiar look and curved edges. Mindmaps, decision diamonds and wrapped labels in left-to-right flowcharts follow Mermaid 12's new style (#271).
- The desktop app runs on Electron 45.

### Fixed

- The Export dialog's buttons can be reached in a short window (#244).
- In a `.mmd` diagram file, `Ctrl+F` opens Markloom's find bar instead of a light search panel that ignored dark mode (#245).
- In rich text, with a block selected (a link definition, front matter, a formula or an image):
  - `Ctrl+Home` and `Ctrl+End` go to the start and end of the document, and with `Shift` they select up to there (#246, #267).
  - `Ctrl+X` and `Ctrl+C` cut and copy the block every time, even on a busy machine (#252).
- A missing image appears once its file turns up, when the window gets focus back, in both editors. In rich text, a broken web image shows the missing-image box instead of the browser's broken icon (#250).

## [0.9.0] - 2026-10-29

### Added

- Dark mode. Markloom follows your system by default, or pick Light or Dark in Settings → Appearance or with the *Theme* command in the command palette (#1, #228, #233).
  - It covers the app, both editors, the preview, code highlighting, callouts, math errors, find matches, version history, the export dialog and the desktop window with its title bar, which opens dark with no white flash (#229, #230, #232, #236–#238).
  - Mermaid diagrams get their own dark palette and redraw when the theme changes (#231). Labels on shapes you colour yourself (`style X fill:…`) switch to dark or white text so they stay readable, in both themes and in exports (#235).
  - Images show as authored, the logo turns white, and every export stays light.
- Export → Image → **Save as one image** puts every page into one tall PNG, scaled down if it would pass the 32,767-pixel limit for an image (#222).
- Front matter: a YAML `---` block at the top of a document shows as one collapsed block listing its keys, in the preview and in rich text (read-only there, saved byte for byte). Exports leave it out, and the export title skips it (#3).

### Changed

- The styles moved to Tailwind CSS 4. The web version now needs Chrome 111, Safari 16.4 or Firefox 128 or later (#59).
- Primary buttons, danger text and focus rings use the theme's colours (#237).

### Fixed

- In rich text, a key pressed right after clicking a block (a link definition, front matter, a formula or an image) could act at the top of the document instead: Delete did nothing, or the caret jumped up (#234).

## [0.8.0] - 2026-10-23

### Added

- Export to images: a new Image format in the Export dialog shows the document page by page, like a print preview, and saves the current page as a PNG or every page as a .zip (#191, #193, #194). Tall tables, code blocks, lists and paragraphs break across pages instead of shrinking (#195).
- Page size (A4 or Letter) and orientation (portrait or landscape) for Image and PDF export, remembered between sessions (#197). PDF export prints exactly the pages the preview shows (#196).
- Math: `$…$` and `$$…$$` formulas render with KaTeX in the preview, rich text (typeset and editable), PDF and HTML, and as images in Word and Copy as rich text. Export warns about formulas with errors, with their line (#2, #199–#202).
- Footnotes (`[^1]`) in the preview, exports and rich text, and as real footnotes in Word (#4, #203, #204).
- Focus mode (`Ctrl+Shift+Enter`) hides everything but the page; the line you're writing stays centred and other paragraphs dim (#9, #205, #206).
- A Settings window (`Ctrl+,`) with editor preferences, version history limit, storage used and Clear all, and What's new after an update (#154–#156).
- Desktop: check for updates from Settings, minimize and close to the tray, open a folder passed on the command line, and on Windows "Open with Markloom" in the Explorer menu (#157–#160).
- Recent folders, and recent files, on the start screen and in the command palette (#17).
- Smart typography (curly quotes, dashes, ©) can be turned off for the preview and exports (#208).
- The web version can count page views with Google Analytics, only if you allow it; nothing else is tracked, and the desktop app never includes it (#210).
- An end-to-end test suite that runs every feature in Markdown mode and in Rich text on its own, used as the check on pull requests (#214–#216).

### Changed

- The file tree lists folders and the documents Markloom opens (Markdown and `.mmd`), not every file (#198).
- The Markdown source editor highlights GFM: strikethrough, tables and task lists, and the Strikethrough button shows its state (#207).
- Rich text shows callouts as the same coloured, titled boxes as the preview (#211), and keeps reference-style links as written (#186).
- Inserting a table, diagram or other block puts it after the block you're in; the Link button selects the link text first (#162).
- Relative images in raw HTML `srcset` and `<picture>`, and video and audio sources, resolve against the document (#185).
- Browser PDF export names the file after the File name field and says what to pick in the print dialog (#165).
- A focus ring shows on the writing surface, and a new document from a template gets focus (#164).

### Fixed

- In rich text, a key pressed right after a click acted on the old caret position on a busy machine: text could land at the top, an emptied heading saved wrongly, and an export could miss the last edit (#217).
- Search results and "Show line" requests land on the right block in rich text, including below link and footnote definitions, and no longer jump the Markdown editor later (#189).
- The web version kept failing to load if the browser couldn't write its offline cache (#213).
- Tab and keys no longer reach controls inside rendered raw HTML in rich text (#183), and an HTML block's source stays open when the window loses focus (#184).
- Clicking a tab's close button no longer moves focus to a hidden button (#187).

## [0.7.0] - 2026-10-22

### Added

- Page width for rich text and the preview: Readable, Wide or Full, from the editor toolbar or the command palette, remembered between sessions (#180).
- The web version can be installed as an app from Chrome or Edge, opens offline after the first visit, and once installed can open `.md` files from the system's Open with menu (#177).
- Rich text renders raw HTML the way the preview does: images, line breaks, links and inline tags show as formatted content, and unpaired tags such as `<div align="center">` become small markers instead of code. Click a block to edit its HTML (#181).
- A new logo: a pen drawing a line, used for the app icon, the title bar and link previews.

### Changed

- Images in the preview and rich text sit inline, as on GitHub, so rows of badges no longer stack one per line.
- The web version has a description, link-preview card and search metadata.
- Accessibility: the tab bar exposes only tabs to screen readers, the editor placeholder meets contrast, the Commands button's name matches its label, and "Skip to document" moves focus into the editor (#176).

### Fixed

- Rich text no longer deletes link reference definitions (`[d]: https://…`) and footnote definitions when you edit a document (#178).
- Text typed right after a link in rich text is plain text, not part of the link (#163).
- Diagram error details show the same document line as the summary (#166).
- A heading emptied in a new document is written as `# `, as in Markdown mode (#169).
- Search results in `.mmd` files open at the matching line (#172).

## [0.6.0] - 2026-10-22

### Added

- Markloom runs in the browser with nothing to install: the web version is published at [boudou.github.io/Markloom](https://boudou.github.io/Markloom/) with every release.
- Quick open (`Ctrl+P`) finds any file in the open folder by name (#5).
- Search across files (`Ctrl+Shift+F`): a Search view in the sidebar lists matching lines grouped by file, with match case, whole word and regular expressions; clicking a result opens the file at that line (#6).
- Copy as rich text, in the title bar and the command palette, copies the selection or the whole document so it pastes formatted into email, Google Docs or Confluence, with diagrams as images (#8).
- The status bar shows the version and links to the user manual and the source; the web version also links to the desktop download.

### Changed

- New documents are numbered (Untitled 2, Untitled 3…), so tabs and the save prompt tell them apart; the palette says "Insert ER diagram" and "Insert Gantt chart", and the Export tooltip mentions Web page (#151).
- Both editors share one image cache: an image edited in another app now refreshes in rich text too, and the desktop app reads a file in one call (#123).
- Every way of opening a document (file tree, recent files, links, files from the OS) goes through one path (#106).
- macOS builds are ad-hoc signed, so macOS offers **Open Anyway** instead of calling the app damaged; the README explains Windows Smart App Control (#161).

### Fixed

- Rich text no longer writes an emptied paragraph as `<br />` or an emptied heading as a bare `#` (#152).
- Images addressed as `//host/…` are no longer reported missing by the export check and are embedded in exports (#119).

### Internal

- Event targets are narrowed instead of cast (#139).

## [0.5.0] - 2026-10-22

### Added

- Unsaved Untitled documents are kept as drafts and offered back after a crash or an unexpected close (#150).

### Changed

- Undo history survives switching tabs, and each editor keeps its own history when you switch between Markdown and Rich text (#144, #145).
- Shortcut hints have spoken names for screen readers, and the title bar and command palette share one set of command labels (#124, #128).
- Exports load images and diagrams in parallel, word and character counts take one pass, and the template dialog loads only when opened (#105, #108, #126).
- Saved settings move to version 1: unused keys are removed from `markloom-settings` on first launch; recent files, editor options, auto-save, split ratio and the last session are kept (#91).
- Internal cleanup: shared path, error-message and diagram helpers, one fence model in the Markdown parser, stricter types, and removal of unused code (#92, #107, #115, #120, #121, #122, #125, #127, #129, #130, #131, #132, #134, #135, #136, #137, #138).

### Fixed

- Rich text: Ctrl+S, export or close right after typing now include the last keystrokes (#110).
- Rich text: the task-list shortcut creates a real task item instead of a bullet reading "[ ]" (#111).
- Rich text keeps a titled Mermaid fence's title when the block is edited (#115).
- Focus returns to the editor after the Insert and Text style menus, rich-text dialogs, and a dialog opened from another dialog (#112, #148).
- Ctrl+/ opens Keyboard shortcuts in the Markdown editor instead of commenting the line (#146).
- Bold can be removed from bold+italic text (#147).
- Clicking a heading in Contents scrolls only the preview, not the whole window, and line jumps land in the tab they were meant for (#133, #143).
- A word goal set on an unsaved document survives its first save (#149).
- Headings such as `## Title` keep their ids and can be linked to, and repeated headings get the same ids in the preview and rich text (#109, #116).
- Diagram errors point at the right line, including errors at the end of a diagram, in both editors (#117).
- Portable Markdown export keeps diagrams inside quotes and lists, and embeds images whose paths contain escaped characters (#114).
- The file tree handles two folders with the same name and ignores a folder read that finishes after you opened another folder (#118).

## [0.4.0] - 2026-10-21

### Added

- Auto-save: turn it on from the status bar or the command palette (off by default). Documents saved to a file are written 30 seconds after you stop typing, each on its own timer, and the status bar shows each document's own result (#75, #141).
- Find and replace shows a live match count while you type, in both editors (#79).
- Version history collapses unchanged lines in the comparison and loads quickly however many versions a document has (#88).

### Changed

- Faster typing in large documents: the app no longer re-renders on every keystroke, and scroll sync, rich-text decorations, word counts and resize drags do less work per frame (#66, #85).
- Diagrams render once and are reused across the preview, rich text, the diagram editor and exports (#77).
- Images in the preview are read once and re-checked when you come back to the window, instead of on every pause in typing (#72, #95).
- Shortcut keys show correctly on macOS and Windows, and the Shortcuts window finds plain key names (#82, #96).
- In Regex mode, `\n` and `\t` in the replacement insert a line break and a tab; outside Regex mode the replacement is inserted exactly as typed (#70, #142).
- Building from source needs Node.js 22.18 or newer, which `npm run lint` requires; CI now runs the lint (#103).

### Fixed

- Undo never brings back another document's text, and Save As keeps your scroll position (#71).
- Export no longer fails silently on unusual image paths, rewrites images inside code blocks, or hangs after a failed font read; repeated diagrams in a web page export get their own ids (#73, #98).
- A Mermaid fence with a title is treated the same everywhere (#74), and the diagram editor's Refresh redraws the diagram (#97).
- Heading links (`#see-docs`) match the Contents panel and GitHub (#81).
- Open folders keep their contents after Refresh, and read errors show their real reason (#84, #99, #100).
- Templates insert today's date even when the app has been open since an earlier day (#83).
- Find Next lands on the nearest match after you edit, and the find bar no longer errors when switching modes (#93, #94).
- Resize handles follow only the pointer that started the drag (#102).

### Security

- Desktop: opening a document trusts only document, image and PDF files in its folder (never a whole home folder or drive), and only documents, and images in `assets/`, can be written (#67).
- Desktop: PDF export can no longer read local files into the PDF (#68).
- Desktop: linked files open in locked-down windows (no app access, no scripts except the PDF viewer), SVGs show as images, other types download, and the app only answers its own window (#69).
- CI runs with a read-only token (#90).

## [0.3.0] - 2026-10-20

### Added

- Selection count: while text is selected, in either editor, the status bar shows its words and characters (#10).
- Word goals: set a word count for a document in *Document statistics*; the status bar shows progress and turns green when you reach it. Goals are remembered per document (#10).

### Changed

- Menus, popovers, context menus, tooltips and dialogs take on [interior.dev](https://interior.dev)'s look and motion: a hairline-ringed surface, a spring-in and quick-out, one highlight that slides between menu items (and command palette rows), light tooltips that rise on first show and swap between neighbours, and buttons that press down.

## [0.2.0] - 2026-10-20

### Added

- Callouts: GitHub-style `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` and `[!CAUTION]` quotes show as coloured, titled boxes in the preview and in Word, PDF and HTML exports (#13).
- Copy button on code blocks in the preview.

### Changed

- The Markdown / Rich text switch slides between modes, and the export button no longer changes width while it works (both after [interior.dev](https://interior.dev)).
- Toolbar tooltips open straight away once one is showing, instead of waiting each time.
- Dependencies updated, including TypeScript 7 and Vite 8 (builds are about three times faster). Building from source needs Node.js 22.12 or newer.

### Fixed

- `Ctrl+Shift+M` now switches between Markdown and Rich text while the Markdown editor has focus.

### Security

- Resolved all open Dependabot alerts: KaTeX 0.19 for Mermaid's math labels, and newer postcss-selector-parser and global-agent in the build tooling.

## [0.1.0] - 2026-10-20

First public release.

### Added

- Split-view Markdown editor (CodeMirror) with live preview and line-anchored scroll sync.
- Rich-text editor (Milkdown) that keeps untouched Markdown byte-for-byte.
- Live Mermaid diagrams, with errors reported against document line numbers.
- Export to Word (.docx), PDF, standalone HTML and portable Markdown, with diagrams and images embedded.
- Multiple tabs, folder tree, outline, recent files, templates, version history and session restore.
- Find and replace in both editors, command palette and a single keyboard-shortcut table.
- Dropped and pasted images saved to `assets/` beside the document.
- Desktop app (Electron) with file associations for `.md`, `.markdown` and `.mdx`.
- Installers for Windows, macOS and Linux, built by CI and attached to each release.
- [Wiki](https://github.com/boudou/Markloom/wiki) with a user manual and shortcut reference.

[Unreleased]: https://github.com/boudou/Markloom/compare/v0.12.0...HEAD
[0.12.0]: https://github.com/boudou/Markloom/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/boudou/Markloom/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/boudou/Markloom/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/boudou/Markloom/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/boudou/Markloom/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/boudou/Markloom/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/boudou/Markloom/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/boudou/Markloom/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/boudou/Markloom/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/boudou/Markloom/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/boudou/Markloom/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/boudou/Markloom/releases/tag/v0.1.0
