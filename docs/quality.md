# Quality report

`dg quality` evaluates a rendered diagram for readability problems before you publish it. It reuses the same layout and scene data as every other export, so the report is destination-agnostic but can be checked against a target preset.

## CLI

```bash
dg quality file.dg
dg quality file.dg --target docs
dg quality file.dg --target slides --theme light --json
```

Exit codes follow the rest of the CLI: `0` means no errors, `1` means problems were found, `2` means bad usage.

`dg optimize file.dg [--preset id] [--json]` runs the same measurements at a preset's exact content size and proposes the better of the `right` or `down` layout. It is read-only: the proposal is never saved or exported, and its exit status uses the current source's quality result, so a fix that is only proposed still exits `1`. See [Command line › Layout proposals](cli.md#layout-proposals). The MCP tool `optimize_layout` returns the same report; its `applied` and `saved` fields are always `false`.

## Targets

| Target | Width | Height | Use |
|---|---|---|---|
| `docs` | 624 px | — | Google Docs page content width |
| `slides` | 960 px | 540 px | 16:9 presentation slide |
| `a4` | 650 px | 979 px | A4 portrait content area (794×1123 px page less 72 px margins) |
| `letter` | 672 px | 912 px | US Letter portrait content area (816×1056 px page less 72 px margins) |
| `confluence` | 760 px | — | Confluence full-width column |
| `notion` | 708 px | — | Notion full-width page |
| `github` | 860 px | — | GitHub README content width |

## Findings

Each finding has:

- `severity`: `error`, `warning`, or `info`
- `category`: what kind of problem it is
- `message`: human-readable description
- `suggestion`: how to fix it
- `bbox`: location and size in scene coordinates, when applicable
- `ids`: stable IDs of the nodes/edges involved, when known

Font-size findings include a few bounded examples of the smallest non-title text role and label sample; `ids` lists up to five owner IDs when available. The bbox remains the whole scene because font size is measured at placement scale. Examples help locate labels to shorten, but are not exhaustive, and ownerless text (such as ER key markers) has no ID. Attribution uses only text already present in the rendered scene and does not expose source-file or storage metadata.

Categories:

- **collision**: node/node overlap (error), label/node overlap, label/label overlap, or edges passing through nodes (warning)
- **clipped-label**: text that extends past the scene edge (error)
- **crossing**: edge/edge crossings
- **whitespace**: very sparse or very dense use of the scene area
- **font-size**: text that would be too small when placed at the target size (see below)
- **density**: many nodes in a small area
- **contrast**: custom colours that fall below WCAG AA contrast under the chosen theme
- **aspect-ratio**: diagrams that are very long and thin
- **page-fitting**: diagrams wider or taller than the target page

## Text size

Text sizes are reported in points (pt) at the size they are placed on the destination. Scene text sizes are CSS px, so they convert with 1 pt = 4/3 CSS px (1 px = 0.75 pt, per [CSS absolute lengths](https://www.w3.org/TR/css-values-4/#absolute-lengths)). Examples: 12 px text at 1:1 is 9 pt; the same text in a diagram placed at half width is 4.5 pt.

- The measurement ignores raster density. A 3× PNG does not make text larger on the page.
- Diagrams are never upscaled. A scene smaller than the target keeps its natural size.
- When a target has a height, the scene is also constrained by that height, so a tall diagram is measured at the scale that fits it.
- Presets with margins are measured against the content area (page size less margins), not the page.
- A scene without text (other than titles) produces no font-size finding or preview warning.

Earlier versions reported CSS px values under a pt label, which overstated text size by 4/3. Scores and warnings for diagrams with small text can therefore drop after this correction; that is the corrected physical measurement, not a stricter threshold. Historical eval results are not rewritten.

## JSON output

`--json` returns a structured report for agents and CI:

```json
{
  "ok": true,
  "score": 91,
  "findings": [],
  "summary": { "errors": 0, "warnings": 0, "info": 0 },
  "target": { "name": "docs", "width": 624 },
  "readability": { "smallestTextAtPageWidth": 10.5, "aspect": 1.2 }
}
```

The score is `0–100`. It is reduced by existing readability penalties plus each finding (`error` = 12, `warning` = 4, `info` = 1). `ok` is `true` only when there are no `error` findings. A score of 100 means these heuristics found no penalty; it does not certify a perfect layout or semantic correctness.

## Library use

```ts
import { layout, qualityReport } from "@dg/core";

const scene = await layout(compiled);
const report = qualityReport(scene, compiled.doc.colors, { target: "docs", theme: "both" });
```

## Limitations

- Contrast checks only run when the diagram supplies custom colours. Default themes are assumed to meet the target.
- The report operates on the rendered scene, so it cannot detect semantic problems that do not have a geometric consequence (for example, a missing edge).
- Some overlaps between a node and its own label are expected and are not reported.
