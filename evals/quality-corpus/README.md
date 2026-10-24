# Quality regression corpus

A fixed set of valid dg diagrams that the local quality checks run over, so a change to the layout, the renderer or the quality rules shows up as a per-case difference.

## What's here

| Path | What it is |
|---|---|
| `catalog.json` | 104 cases. Each has a stable `id` (`kind/slug`), `kind`, `scenario`, `origin`, `source` and a `description`. |
| `cases/<kind>/*.dg` | 73 authored sources. |
| `models/commerce.dg` | Shared model used by the architecture cases. |
| `baseline.json` | Committed per-case severe and warning counts, score, and semantic and SVG hashes. |
| `../../scripts/quality-corpus.ts` | The runner. |
| `../../packages/core/test/quality-corpus.test.ts` | The corpus test. |

The other 31 cases reuse existing sources by path: `examples/*.dg` and `evals/fixtures/perfect/*.dg`. Nothing is copied. If one of those files changes, its baseline changes too, and the runner says so.

## Coverage

- 104 cases across all 26 registry kinds. Each kind has exactly four: `baseline`, `long-labels`, `dense` and `structure`. The structure scenario means group, branch or deep nesting where the kind supports it. Otherwise it is a different structural variant, such as the chart plot type, the venn set count, or the sankey fan-in.
- Every case is a distinct diagram. Its semantic hash covers kind, nodes, edges, steps, view, chart, layout hints and used model nodes. Titles, colours and file names are excluded. The test checks that all 104 semantic hashes are unique.

## Running

```bash
node scripts/quality-corpus.ts                 # human summary; compares to baseline.json
node scripts/quality-corpus.ts --kind chart    # one kind (no baseline update allowed)
node scripts/quality-corpus.ts --case er/baseline-orders
node scripts/quality-corpus.ts --json          # full JSON to stdout
node scripts/quality-corpus.ts --out /tmp/corpus.json   # write a report only where you say
node scripts/quality-corpus.ts --update-baseline        # full run, all cases must pass
npx vitest run packages/core/test/quality-corpus.test.ts --maxWorkers=1
```

Runs are sequential. No SVG files are written into the repo, and the SVG output contains no embedded source. Exit code 1 means a failed case, a severe increase, a meaning change, or a new or removed case. Exit code 2 means bad arguments.

## Baseline rules

- A case that fails to compile, lay out, or produce finite positive dimensions is a **failure**, not a quality finding. Any compile diagnostic counts.
- **Severe counts may not rise.** Improvements are reported. A rise fails the run until someone reviews it and runs `--update-baseline`.
- A **meaning change** (the semantic hash differs) also fails until it is reviewed and the baseline updated.
- A **render-only change** (the SVG hash differs) is reported as information.
- Timing is measured and printed but never compared with the baseline.

## Current baseline (renderer 2)

104 of 104 cases pass. Total 17 severe findings across 17 cases, one each, and 255 warnings. The accepted renderer-2 baseline is commit `68dd6e0`. Those findings are kept, not suppressed:

- `er/baseline-orders` (from `examples/orders-schema.dg`)
- `dfd/dense-order-processing`, `dfd/long-labels-payment`, `dfd/structure-admin-zones`
- `architecture/long-labels-journey`
- `er/dense-eight-tables`, `er/long-labels-hr`
- `gantt/long-labels-migration`
- `git/dense-sprint-history`, `git/structure-hotfix-merges`
- `model/dense-marketplace`, `model/long-labels-payments`, `model/structure-nested-groups`
- `orgchart/dense-engineering-org`
- `usecase/dense-clinic-booking`, `usecase/structure-two-systems`
- `wbs/dense-three-deliverables`

Known limits of these numbers:

- The severe findings are what `qualityReport` reports today. Some are probably layout-engine weaknesses and some may be rule noise. The corpus records them without deciding which.
- `examples/aws-orders.dg` has one severe finding but is not in the corpus. It was not needed for coverage.
- Warnings are high on sequence and C4 (for example `sequence/baseline-place-order` and `c4/baseline-shop`). These come from the existing examples and the current rules.
- The baseline depends on renderer version 2. The committed `baseline.json` is renderer 2; changes to SVG hashes are reported as render changes, and the severe baseline still applies.

## Unapplied optimizer recommendations

The layout optimizer is advisory and does not update this corpus or the committed baseline. For **12** of the 17 severe cases, it reports an improving `down` direction with exact placement boxes and unrelaxed thresholds. These recommendations are **not applied**: the corpus still measures the default placement. The 12 are `usecase/dense-clinic-booking`, `usecase/structure-two-systems`, `dfd/long-labels-payment`, `dfd/dense-order-processing`, `dfd/structure-admin-zones`, `er/baseline-orders`, `er/long-labels-hr`, `er/dense-eight-tables`, `architecture/long-labels-journey`, `model/long-labels-payments`, `model/dense-marketplace` and `model/structure-nested-groups`.

The remaining **5 specialized severe cases** get no direction proposal: `orgchart/dense-engineering-org`, `gantt/long-labels-migration`, `wbs/dense-three-deliverables`, `git/dense-sprint-history` and `git/structure-hotfix-merges`. Honest remedies are a larger placement, the raw/natural preset or manual source simplification. Raster density does not change point size. The optimizer does not provide generic all-type optimization, and no threshold, case or baseline was changed for this UI slice.

## What this does NOT prove

- It does not insert diagrams into real Google Docs, Confluence or Notion. Export sizing and placement are checked with the `qualityReport` target numbers only.
- It does not cover a mobile or device matrix, or real browser rendering.
- It does not call any paid AI model, and it makes no network calls.
- It does not show that the diagrams are good for readers. Scores and severe counts are proxies, not a usability study.
- It does not replace the full `vitest` suite or the release-gate checks.
