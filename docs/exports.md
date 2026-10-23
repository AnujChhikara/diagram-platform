# Exports

One diagram, every destination. All formats come from the same layout, so they match exactly.

| Destination | Format | How |
|---|---|---|
| Google Docs | PNG at 3× the page width (1,872 px), capped under Docs' 25-megapixel limit | Editor: *Copy for Docs*, then paste. CLI: `dg export file.dg -f docs` |
| GitHub, GitLab | SVG that follows the reader's light or dark theme | Commit `file.svg` beside `file.dg`; link `![Title](file.svg)` |
| GitHub, GitLab, Notion (native) | Mermaid block | Editor: *Copy as Mermaid*. CLI: `dg export file.dg -f mermaid -o -` |
| Slides, Confluence, Notion, Slack | PNG at 2×, light or dark | Editor: *Download PNG*. CLI: `dg render file.dg -o file.png` |
| Print, email, attachments | Vector PDF, page sized to the diagram | Editor: *Download PDF*. CLI: `dg render file.dg -o file.pdf` |
| Tools that refuse PNG | JPEG at 2× | Editor: *Download JPEG*. CLI: `dg render file.dg -o file.jpg` |
| Code and other tools | JSON model | `dg export file.dg -f json -o -` |
| Check layout before exporting | Quality report | `dg quality file.dg` |

## SVG

- **Theme:** with `--theme auto` (the default) the SVG carries both palettes and picks one with `prefers-color-scheme`, so it suits GitHub's light and dark modes. `light` and `dark` fix one.
- **Fonts:** the SVG embeds the subset of Inter it uses (only the letters that appear, about 5 to 20 KB), so it looks the same on machines without Inter. `--no-fonts` leaves it out.
- **Source:** see below.
- Only the styles a diagram uses are included, and output is byte-for-byte stable, so committed SVGs only change when the diagram does.

## PNG and JPEG

Rendered with resvg and the bundled Inter font, so they look identical on every machine, with no browser involved. `--scale` sets the pixel ratio (default 2, up to 6).

## PDF

A single vector page the size of the diagram, with Inter embedded. Text is real text: it can be selected, searched and copied with its spaces. The `.dg` files are attached to the PDF, and most PDF readers list them under attachments.

## Mermaid

Sequence, flow, schema, class, state, mind map, plan, timeline, quadrant and Sankey diagrams map to their Mermaid equivalents. Architecture views, models, swimlanes, C4, org charts and Venn diagrams become flowcharts. The export lists what it leaves out (icons, pins, async arrows, units). Exports are checked against real Mermaid 11.4.1.

## The source travels with the picture

Every SVG and PNG that dg exports carries the diagram's text, and the text of any file it `use`s:

- SVG: inside `<metadata id="dg-source">`.
- PNG: in a compressed `iTXt` text chunk named `dg-source`.
- PDF: the `.dg` files as attachments.

To get it back, drop the file onto the editor, or run `dg source file.png` (add `-o folder` to write every file). This is how a diagram found in a wiki or a chat becomes editable again.

Leave it out with `--no-source`, `include_source: false` from an agent, or *Copy SVG markup* in the editor.

### When the source is lost

Some apps re-encode pasted images and drop everything but the pixels. Google Docs does this, and so do some chat tools. The picture survives; the embedded text does not. Until the Google Docs add-on exists (it will store the source beside each image), keep the `.dg` file in a repository and link to it from the document.
