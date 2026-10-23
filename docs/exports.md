# Exports

One diagram, every destination. All formats come from the same layout, so they match exactly.

| Destination | Format | How |
|---|---|---|
| Google Docs | PNG at 3× the page width (1,872 px), capped under Docs' 25-megapixel limit | Editor: *Copy for Docs*, then paste. CLI: `dg export file.dg --preset google-docs` or `dg export file.dg -f docs` |
| GitHub, GitLab | SVG that follows the reader's light or dark theme | Commit `file.svg` beside `file.dg`; link `![Title](file.svg)`. Presets: `github-readme-light`, `github-readme-dark` |
| GitHub, GitLab, Notion (native) | Mermaid block | Editor: *Copy as Mermaid*. CLI: `dg export file.dg -f mermaid -o -` |
| Slides, Confluence, Notion, Slack | PNG at 2×, light or dark | Editor: *Download PNG*. CLI: `dg render file.dg -o file.png`. Presets: `slides-16-9`, `confluence-narrow`, `confluence-full`, `notion-narrow`, `notion-full` |
| Print, email, attachments | Vector PDF, page sized to the diagram | Editor: *Download PDF*. CLI: `dg render file.dg -o file.pdf`. Presets: `a4-portrait`, `a4-landscape`, `letter-portrait`, `letter-landscape` |
| Tools that refuse PNG | JPEG at 2× | Editor: *Download JPEG*. CLI: `dg render file.dg -o file.jpg` |
| Code and other tools | JSON model | `dg export file.dg -f json -o -` |

## Presets

Presets capture destination-aware defaults: page size, margins, pixel density, theme, and whether transparent output makes sense.

```bash
dg presets                              # list all presets
dg export file.dg --preset github-readme-dark -o file.svg
dg export file.dg --preset a4-portrait -f pdf -o file.pdf
dg export file.dg --preset slides-16-9 -f png -o slide.png
```

Available presets:

| Preset | Purpose | Default format | Notes |
|---|---|---|---|
| `google-docs` | Google Docs page content width | PNG | 624 px at 3× density, 25 MP cap |
| `slides-16-9` | Slides / PowerPoint slide | PNG | 1920×1080 px, transparency supported |
| `confluence-narrow` | Narrow Confluence column | PNG | 760 px wide |
| `confluence-full` | Full-width Confluence page | PNG | 1200 px wide |
| `notion-narrow` | Notion narrow view | PNG | 730 px wide |
| `notion-full` | Notion full-width view | PNG | 1140 px wide |
| `github-readme-light` | GitHub README (light) | SVG | 888 px wide, transparent |
| `github-readme-dark` | GitHub README (dark) | SVG | 888 px wide, transparent |
| `a4-portrait` | ISO A4 page | PDF | 794×1123 CSS px, 72 px margins |
| `a4-landscape` | ISO A4 landscape | PDF | 1123×794 CSS px, 72 px margins |
| `letter-portrait` | US Letter page | PDF | 816×1056 CSS px, 72 px margins |
| `letter-landscape` | US Letter landscape | PDF | 1056×816 CSS px, 72 px margins |

Use `--format` with a preset to pick a supported format. Unsupported combinations are rejected with the reason:

```bash
$ dg export file.dg --preset google-docs -f svg
dg: svg is not supported by the Google Docs page width preset; supported: png
```

Override preset defaults with `--scale`, `--theme`, `--margin` and `--transparent` where the destination supports it.

## Export quality preview

Raster exports show a quality preview that warns when the cloud raster limit (4 million pixels and 8,192 px per side) forces a downscale, when text will be too small at the destination width, or when the diagram is much wider than the target.

```bash
$ dg export big.dg --preset slides-16-9 -f png --scale 6
warning: cloud raster limit (4,000,000 pixels and 8,192px per side) forces scale from 6.00 to 1.05 (…)
```

## SVG

- **Theme:** with `--theme auto` (the default) the SVG carries both palettes and picks one with `prefers-color-scheme`, so it suits GitHub's light and dark modes. `light` and `dark` fix one.
- **Fonts:** the SVG embeds the subset of Inter it uses (only the letters that appear, about 5 to 20 KB), so it looks the same on machines without Inter. `--no-fonts` leaves it out.
- **Source:** see below.
- Only the styles a diagram uses are included, and output is byte-for-byte stable, so committed SVGs only change when the diagram does.

## PNG and JPEG

Rendered with resvg and the bundled Inter font, so they look identical on every machine, with no browser involved. `--scale` sets the pixel ratio (default 2, up to 6). Presets choose a scale that fits the destination by default.

## PDF

A single vector page the size of the diagram, with Inter embedded. Text is real text: it can be selected, searched and copied with its spaces. The `.dg` files are attached to the PDF, and most PDF readers list them under attachments.

With print presets (`a4-*`, `letter-*`) the PDF page is sized to the paper and the diagram is scaled to fit inside the margins.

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
