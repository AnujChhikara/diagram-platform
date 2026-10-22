# The editor

Start it with `pnpm dev` and open http://127.0.0.1:5173/editor.html. The page talks to the local render API on port 5180, which `pnpm dev` starts too. Everything stays on your machine. Your files live in the browser's local storage; download a file to keep it in a repository.

## Layout

- **Files** on the left: every `.dg` file in the workspace. The first visit loads the examples. *New file* picks a kind from a list and starts from its example. Files can `use` each other by name, for example `use ./system.dg`.
- **Text** in the middle, with highlighting, completion of keywords, node types and ids (`Ctrl` + `Space`), and the *Problems* panel underneath.
- **Preview** on the right, redrawn about a fifth of a second after you stop typing. When the text has an error the last good picture stays, greyed out, until it is fixed.

Drag the bar between text and preview to resize them.

## Fixing problems

Each problem shows its code, its line and column, and a message. When dg knows the fix (a misspelt keyword, a typo in an id, `=>` instead of `->`), a button applies it, and the same fix is offered from the lightbulb in the text's margin. Click a problem to jump to it.

## Moving things by hand

In graph diagrams (models, architecture views, flows, state machines, database schemas, class diagrams and C4) the preview's nodes can be moved:

- **Drag a node** to where you want it. The picture redraws as you drag, edges follow, and when you let go dg writes a line such as `pin api 320 96` into an `@layout` section at the end of the file. Positions snap to an 8-unit grid; hold `Alt` to place freely.
- **Drag a group by its title strip** to move it with everything inside.
- **Arrow keys** move the focused node by 8 units, or 40 with `Shift`.
- **Double-click** a moved node, or press `Delete`, to unpin it.
- **Reset positions** in the preview toolbar removes every pin.

Only the `pin` lines change, so your comments and the rest of the text are untouched, and undo works as usual. Everything you did not pin is still laid out automatically. See [layout](layout.md).

## Importing

*Import a diagram* in the files toolbar takes Mermaid, PlantUML, draw.io or D2, pasted or chosen from a file, and opens the result as a new `.dg` file. Lines that could not be carried over are listed at the top of the new file as comments. You can also drop a `.mmd`, `.puml`, `.drawio` or `.d2` file anywhere on the page. See [importing](importing.md).

Dropping an SVG or PNG that dg exported opens its source again. If a file with the same name and different text is already open, the dropped files go into a folder named after the diagram, so nothing is overwritten.

## Exporting

The *Export* menu:

| Item | What you get |
|---|---|
| Download PNG (light or dark) | 2× image for slides, wikis and chat |
| Download SVG | follows the reader's theme; fonts and source embedded |
| Download PDF | vector page, fonts embedded, `.dg` files attached |
| Download JPEG | for tools that refuse PNG |
| Copy for Google Docs | page-width PNG on the clipboard, sharp at 100% zoom |
| Copy SVG markup | the SVG text, without the embedded source |
| Copy Markdown snippet | `![Title](diagrams/name.svg)` |
| Copy as Mermaid / Download .mmd | a Mermaid block, with notes on anything Mermaid cannot show |
| Download .dg source | the text file |

*Copy for Docs* is also a button in the preview toolbar. See [exports](exports.md).

## Saving and history

With the cloud version (`pnpm dev:cloud`) and signed in, files are saved to your account as you type; the status bar shows *Saving…* and *Saved*. *History* in the toolbar lists the file's versions: click one to preview it, then *Restore* to bring it back (as a new version, so nothing is lost) or *Back to current*. *My diagrams* shows every saved diagram with a thumbnail. Signed out, or with the local server, files stay in this browser.

## Files, folders and workspaces

Each file has a ⋯ menu with *Rename or move*, *Duplicate* and *Delete*; double-clicking a name renames it in place. Typing a folder (`billing/invoice.dg`) moves the file there, and the `use` lines that point at it are fixed. Signed in, the switcher above the files picks the workspace: *Personal* or a team. In a team where you are a viewer the editor is read-only. Teams are managed on the *Teams* page (avatar menu).

## Preview controls

- **Theme:** match the page, or force a light or dark diagram.
- **Zoom:** the `-` and `+` buttons, `Ctrl` + scroll, or `+`, `-` and `0` while the preview has focus. The zoom label switches between *Fit* and 100%.
- **Pan:** drag the background.

## Shortcuts

| Keys | Action |
|---|---|
| `⌘ S` / `Ctrl S` | Format the file (comments are kept) |
| `⌘ Enter` | Render now |
| `Ctrl Space` | Suggest keywords, node types and ids |
| `Ctrl` + scroll, `+` `-` `0` on the preview | Zoom; `0` fits |
| Drag the preview background | Pan |
| Drag a node, or arrow keys on a focused node | Move and pin it |
| `Delete` or double-click on a node | Unpin it |
