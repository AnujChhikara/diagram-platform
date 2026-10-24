# Quality corpus: severe-finding triage

## Status (current)

The current accepted quality-corpus baseline is renderer 2, commit `68dd6e0`: all 104 regression comparisons pass, while quality reports still contain 17 severe findings and 255 warnings. Phase 2 remains pending, production publishing remains off, and real Worker CPU/memory profiling at the hosted budgets remains a release gate.

## Verdict (historical renderer-1 triage)

The corpus is usable as a regression baseline; it does **not** prove placement readability or V1 launch readiness. This document records the earlier renderer-1 triage: 104 cases across all 26 kinds, summing to 18 severe findings and 258 warnings. All 18 severe findings recorded there are `font-size` errors under the default Docs target (624 CSS px wide, 7 pt minimum). None is a severe collision or clipped-label finding, and none is a demonstrable evaluator false positive. They are category **(b)**: the sources are intentionally dense, wide, or long-labelled, and their smallest text becomes genuinely small when each whole diagram is fitted to Docs width. They need a smaller view, an alternate direction where supported, or a larger placement—not a relaxed threshold. The current accepted baseline is 17 severe findings and 255 warnings (renderer 2, commit `68dd6e0`); the tree-only layout improvement changes these counts; the remaining dense cases still need attention.

The finding itself is global: its bounding box is the whole scene and it has no `ids`. “Smallest scene text” below is mapped from the laid-out `TextItem` sizes/content, not an entity supplied by the quality finding. `pt` is the measured size **after fitting to 624 px**, not the source scene font size.

## Method and measurement limits

- Read the current catalog/baseline and used the runner's `bundleFor` helper for **only the 18 baseline cases whose severe count is nonzero**. For each, ran `compile`, `layout`, and `qualityReport` locally and inspected source plus scene geometry. No baseline, corpus source, or implementation file was changed.
- `packages/core/src/text-metrics.ts` takes the smallest non-title `TextItem.size`, scales it by `min(1, targetWidth / scene.width)` (and target height when supplied), then converts CSS px to pt. `packages/core/src/quality.ts` reports an error below 4 pt and a warning below the default 7 pt minimum. Docs has a width target but no height target.
- This is a reproducible placement heuristic, **not a visual or semantic correctness test**. No SVG/PNG was inspected; there is no visual verification here. In particular, line-crossing warnings below are measured intersections, not a judgment that the crossings obscure meaning.

## Severe findings

Every row has exactly one severe finding: `font-size`, bbox = full scene, no finding IDs. The listed text role/content is the smallest-size laid-out text item (often several items tie); this is entity attribution from scene geometry, not from the finding. Every row is classification **(b)**.

| Case | Scene (px) | At Docs width | Smallest scene text item(s) | Other measured findings | Triage |
|---|---:|---:|---|---|---|
| `usecase/dense-clinic-booking` | 1871×418 | 3.3 pt | 13 px `edge-label`, e.g. `include` / `extend` (8 ties) | page-fitting | **(b)** 4 actors, 3 boundaries, 11 use cases and many links create a very wide map. |
| `usecase/structure-two-systems` | 1748×358 | 3.5 pt | 13 px `edge-label`, `include` / `extend` (6 ties) | page-fitting | **(b)** Two boundaries with cross-system relationships remain a wide view. |
| `dfd/long-labels-payment` | 2042×312 | 3.0 pt | 13 px `edge-label`, e.g. `Card number, expiry and billing postcode` | aspect-ratio, page-fitting | **(b)** Long flow captions plus the horizontal trust-zone flow make a 6.5:1 strip. |
| `dfd/dense-order-processing` | 1703×500 | 3.6 pt | 13 px `edge-label`, e.g. `Search queries` (13 ties) | 1 crossing info, 1 crossing warning, page-fitting | **(b)** 6 processes, 2 stores and 13 flows; the crossings are geometry warnings, not the severe finding. |
| `dfd/structure-admin-zones` | 2005×326 | 3.0 pt | 13 px `edge-label`, e.g. `Change for approval` | aspect-ratio, page-fitting | **(b)** Two trust zones and two-way external/internal flows form a 6.2:1 strip. |
| `er/baseline-orders` | 1325×218 | 3.5 pt | 10 px `record-key`, `PK` / `FK` / `UK` | aspect-ratio, page-fitting | **(b)** Four related records in the explicit rightward view; even the compact key markers shrink below threshold. |
| `er/long-labels-hr` | 1545×388 | 3.0 pt | 10 px `record-key`, `PK` / `FK` / `UK` | page-fitting | **(b)** Four tables plus long table/column descriptions widen the rightward layout. |
| `er/dense-eight-tables` | 1374×566 | 3.4 pt | 10 px `record-key`, `PK` / `FK` / `UK` (16 ties) | page-fitting | **(b)** Eight tables and eight relations; the full schema is too wide for the Docs target. |
| `orgchart/dense-engineering-org` | 2340×342 | 2.4 pt | 12 px `member-role`, e.g. `Product engineering lead` | aspect-ratio, page-fitting | **(b)** 19 people/teams in a broad hierarchy; role text is legible at scene scale but not after page fitting. |
| `gantt/long-labels-migration` | 1337×448 | 3.9 pt | 11 px `axis-label`, e.g. `Dec 1` (16 ties) | page-fitting | **(b)** Day-level date ticks and long task labels force a wide chart. |
| `architecture/long-labels-journey` | 1596×271 | 3.4 pt | 11.5 px `node-caption`, e.g. `Amazon API Gateway` | aspect-ratio, page-fitting | **(b)** The source explicitly selects a rightward shopper-to-carrier path with long captions. |
| `model/long-labels-payments` | 1673×511 | 3.2 pt | 11.5 px `node-caption`, `Apache Kafka` | page-fitting | **(b)** Long service descriptions and technology captions spread the model horizontally. |
| `model/dense-marketplace` | 1888×620 | 2.9 pt | 11.5 px `node-caption`, e.g. `React` (11 ties) | 1 crossing info, 3 crossing warnings, page-fitting | **(b)** Two groups, many services and 20 links; crossings are separately measured warnings. |
| `model/structure-nested-groups` | 1384×327 | 3.9 pt | 11.5 px `node-caption`, e.g. `PostgreSQL` | page-fitting | **(b)** Nested groups and their connections produce a wide layered view. |
| `wbs/dense-three-deliverables` | 2478×396 | 2.6 pt | 14 px `member-name`, e.g. `1.1.1.1 Auth` (22 ties) | aspect-ratio, page-fitting | **(b)** Three deliverables with nested work packages make a broad hierarchy. |
| `tree/dense-two-levels` | 4239×396 | 1.5 pt | 14 px `member-name`, e.g. `wrangler.toml` (36 ties) | aspect-ratio, page-fitting | **(b)** The repository tree has about 36 visible items; at 10.7:1 it particularly needs a smaller view. |
| `git/dense-sprint-history` | 3956×455 | 1.5 pt | 13 px `node-label`, e.g. `d1: Start develop` (23 ties) | 1 crossing info, 4 crossing warnings, aspect-ratio, page-fitting | **(b)** Four branches and about 23 commits make a very wide history. |
| `git/structure-hotfix-merges` | 1917×474 | 3.2 pt | 13 px `node-label`, e.g. `r1: Cut release 2.0 [v2.0.0]` | 1 crossing info, 3 crossing warnings, page-fitting | **(b)** Four branches with merges in both directions create a wide history. |

**Classification totals:** (a) 0 severe findings; (b) 18; (c) 0. This does not assert that every diagram's layout is visually good: it says only that the reported severe category accurately measures the configured Docs-width shrink for these scenes. There are 35 baseline warnings among these 18 cases, including crossings and page/aspect warnings; they remain visible and are not reclassified as severe bugs here.

## Direction probe (not a visual fix or baseline update)

As a geometry-only check, I changed the entry source **in memory only** to `direction down` for the 12 severe cases using the layered graph layout, then recompiled/relaid out/reported them. This is a candidate for review, not proof of visual correctness. It cleared the `font-size` **error** in all 12, but six still had a font-size warning below 7 pt: dense clinic 6.6 pt, dense DFD 6.6, long-label HR 5.0, dense ER 6.5, long-label model 5.3, dense model 5.0. The dense DFD probe also reports a crossing warning; the dense model probe reports collision and crossing warnings. The other six reached 7 pt or more. The down-oriented scenes ranged from 265×979 to 1087×1133 px, so width improvement can trade into height; the Docs check used here does not constrain height.

The remaining six severe cases—orgchart, Gantt, WBS, tree and both Git cases—use specialized layout engines, not the graph layout direction option. Their source dimensions and measured findings make smaller views/splitting plausible, but no alternative layout was tested. The probe neither changes the committed baseline nor demonstrates visual or semantic correctness. Since the runner's semantic hash includes `doc.view` and `doc.layout`, changing a case's direction also needs explicit semantic-baseline review; it must not be hidden by updating the baseline blindly.

## Smallest next implementation task

**Make `font-size` findings identify the responsible text item(s), without changing thresholds or counts.** `packages/core/src/quality.ts` currently emits only a full-scene bbox for this category, while collision findings already carry entity IDs. Extend the font-size finding to include the minimum text role and a short text sample, and include an owner ID when that text has one; where multiple items tie, keep attribution deterministic and bounded. Add focused cases in `packages/core/test/quality.test.ts` for an owned text item, an ownerless item (such as an ER key marker), and tied minima. Verify the severity, 7 pt threshold, bbox, and new attribution; the existing 14 tests in that file passed in this triage.

This is diagnostic-only and **does not resolve the 18 readability findings or make the corpus launch-ready**. The subsequent quality task should review smaller views/directions case-by-case, check height and any new collision/crossing findings, inspect rendered images, and review semantic baseline changes separately. Do not tune away the findings.
