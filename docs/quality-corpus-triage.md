# Quality corpus: severe-finding triage and V1 readability acceptance

## Status (current)

The accepted quality-corpus baseline is renderer 2, commit `68dd6e0`: all 104 regression comparisons pass, while quality reports still contain 17 severe findings and 255 warnings. Production publishing remains off, and real Worker CPU/memory profiling at the hosted budgets remains a release gate.

The V1 readability acceptance check is `node scripts/readability-release-check.ts`. It is non-mutating, runs the full corpus, compares against the committed baseline, and exercises the core and CLI public APIs for every severe case. Its machine-readable status is `nonregression`, `remediationPreview`, `hostAcceptance: NOT_RUN`, and `releaseAccepted: false`. Exit code 0 means only the first two passed; it is not V1 launch or host-readability approval. The 17 severe findings remain honest diagnostics.

## Verdict

All 17 severe findings are classification **(b)**: intentionally dense, wide, or long-labelled diagrams whose smallest text becomes genuinely small when the whole diagram is fitted to the Google Docs content width. None is a severe collision or clipped-label finding, and none has been identified as a renderer bug. They are expected diagnostics at the Docs target, not evidence that layout is broken.

The severe target is exact: Google Docs content width, 624 CSS px, 7 pt minimum text. A severe finding is a `font-size` error, which means the smallest placed text is below 4 pt after fitting to that width. The finding bbox is the whole scene because font size is measured at placement scale; attribution now includes bounded text role/sample and up to five owner IDs where available.

## Severe case IDs (17)

Target: `docs` / 624 px / 7 pt minimum; severe threshold < 4 pt.

Layered graph cases (12), which can be previewed with `direction down`:

- `architecture/long-labels-journey`
- `dfd/dense-order-processing`
- `dfd/long-labels-payment`
- `dfd/structure-admin-zones`
- `er/baseline-orders`
- `er/dense-eight-tables`
- `er/long-labels-hr`
- `model/dense-marketplace`
- `model/long-labels-payments`
- `model/structure-nested-groups`
- `usecase/dense-clinic-booking`
- `usecase/structure-two-systems`

Specialized-layout cases (5), which cannot be turned with the graph direction option:

- `gantt/long-labels-migration`
- `git/dense-sprint-history`
- `git/structure-hotfix-merges`
- `orgchart/dense-engineering-org`
- `wbs/dense-three-deliverables`

## Safe alternatives already supported

- Layered cases: run `dg optimize <file> --preset google-docs` or the core `optimizeLayout` API. It proposes `direction down` with exact placement boxes and does not write or export. The down direction clears the font-size error in all 12 cases, but 6 still have a font-size warning: `usecase/dense-clinic-booking` 6.6 pt, `dfd/dense-order-processing` 6.6 pt, `er/long-labels-hr` 5.0 pt, `er/dense-eight-tables` 6.5 pt, `model/long-labels-payments` 5.3 pt, and `model/dense-marketplace` 5.0 pt. The down-oriented scenes range from 265x979 to 1087x1133 px, so width improvement can trade into height; the Docs check used here does not constrain height. `model/dense-marketplace` also reports collision and crossing warnings in the down probe.
- Specialized cases: use a larger placement (`github`, `confluence-full`, `notion-full`, or `slides-16-9`), the `raw`/natural preset, or split/simplify the source. The raw target clears the severe finding because text is measured at its natural scene size. Raster density does not change point size.
- All cases remain valid regression baselines. The findings are reported, not suppressed.

## Residual issues

- The 12 down-direction improvements are not applied to the corpus or baseline. Applying any of them changes `doc.view`/`doc.layout` semantic hashes and requires explicit source edits plus semantic-baseline review.
- Six optimized down layouts still have font-size warnings: `usecase/dense-clinic-booking` 6.6 pt, `dfd/dense-order-processing` 6.6 pt, `er/long-labels-hr` 5.0 pt, `er/dense-eight-tables` 6.5 pt, `model/long-labels-payments` 5.3 pt, and `model/dense-marketplace` 5.0 pt.
- `model/dense-marketplace` also gains collision and crossing warnings in the down orientation.
- Specialized `raw` targets clear at natural scene width only; they are not Google Docs placement proof and still need host placement, zoom, or manual splitting.
- The five specialized cases still need larger/raw placement or source simplification; no direction alternative was tested for them.
- The corpus records counts and hashes only. It does not insert diagrams into real document hosts, inspect rendered images, or measure real Worker CPU/memory.
- Warnings remain high on sequence and C4 cases from the existing examples and current rules; those are not severe findings.

## Core bug candidates

No core code bug was identified from the corpus evidence. The severe findings all map to intentionally dense source diagrams. If a future release check finds a layered case that does not clear its severe finding with `direction down`, or a specialized case that does not clear it under the raw target, treat that as a candidate and report the minimal paths `packages/core/src/optimizer.ts`, `packages/core/src/draw.ts`, and `packages/core/src/quality.ts` with a proposed fix for the next slice rather than editing outside the owned files.

## Tested facts vs not-run predictions

Tested by the release check:

- All 104 corpus cases compile, lay out, and produce finite positive SVG dimensions.
- Severe and warning counts match the committed baseline (17 severe, 255 warnings).
- Semantic and SVG hashes match the committed baseline.
- All 12 layered severe cases have an improving `direction down` preview with no severity regression.
- All 5 specialized severe cases have at least one larger or raw target that clears the severe finding.
- CLI `quality` and `optimize` commands return the same counts as the core APIs for the severe cases.

Not run or predicted:

- Visual correctness of any layout, including the down-direction previews.
- Real Google Docs, Confluence, Notion, or GitHub rendering and insertion.
- Real Worker CPU/memory behaviour at hosted budgets.
- Whether the residual font-size warnings are acceptable to readers.