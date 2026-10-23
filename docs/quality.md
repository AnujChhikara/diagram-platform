# Quality report

`dg quality` evaluates a rendered diagram for readability problems before you publish it. It reuses the same layout and scene data as every other export, so the report is destination-agnostic but can be checked against a target preset.

## CLI

```bash
dg quality file.dg
dg quality file.dg --target docs
dg quality file.dg --target slides --theme light --json
```

Exit codes follow the rest of the CLI: `0` means no errors, `1` means problems were found, `2` means bad usage.

## Targets

| Target | Width | Height | Use |
|---|---|---|---|
| `docs` | 624 px | — | Google Docs page content width |
| `slides` | 960 px | 540 px | 16:9 presentation slide |
| `a4` | 595 px | 842 px | A4 print/page |
| `letter` | 612 px | 792 px | US Letter print/page |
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

Categories:

- **collision**: node/node overlap (error), label/node overlap, label/label overlap, or edges passing through nodes (warning)
- **clipped-label**: text that extends past the scene edge (error)
- **crossing**: edge/edge crossings
- **whitespace**: very sparse or very dense use of the scene area
- **font-size**: text that would be too small when scaled to the target width
- **density**: many nodes in a small area
- **contrast**: custom colours that fall below WCAG AA contrast under the chosen theme
- **aspect-ratio**: diagrams that are very long and thin
- **page-fitting**: diagrams wider or taller than the target page

## JSON output

`--json` returns a structured report for agents and CI:

```json
{
  "ok": true,
  "score": 91,
  "findings": [],
  "summary": { "errors": 0, "warnings": 0, "info": 0 },
  "target": { "name": "docs", "width": 624 },
  "readability": { "smallestTextAtPageWidth": 14, "aspect": 1.2 }
}
```

The score is `0–100`. It is reduced by existing readability penalties plus each finding (`error` = 12, `warning` = 4, `info` = 1). `ok` is `true` only when there are no `error` findings. The score is never 100 for a real diagram, so the report never falsely claims a layout is perfect.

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
