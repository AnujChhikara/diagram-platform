# V1 readability acceptance

This slice assesses the readability gate from actual corpus evidence. It does not relax thresholds, change the corpus baseline, edit diagram sources, or claim a zero-severe corpus. `releaseAccepted` remains `false` until visual and host checks are complete.

## Runnable command

```bash
node scripts/readability-release-check.ts
```

Add `--json` for machine-readable output or `--out <file.json>` to write the report. The command is deterministic, non-mutating, runs with no external accounts or keys. Exit code 0 means nonregression plus remediation preview succeeded only; it is not V1 launch or host-readability approval. Machine-readable fields are `nonregression`, `remediationPreview`, `hostAcceptance: "NOT_RUN"`, and `releaseAccepted: false`.

## Accepted baseline

- 104 of 104 corpus cases pass.
- 17 severe findings and 255 warnings.
- Renderer 2, commit `68dd6e0`.
- Severe target: Google Docs content width, 624 CSS px, 7 pt minimum text; severe means below 4 pt.

## Severe findings are expected diagnostics

All 17 severe findings are `font-size` errors on intentionally dense diagrams. None is a collision or clipped-label finding. The release check verifies that each severe case has an honest supported remediation path:

- 12 layered graph cases have an improving `direction down` preview from the core `optimizeLayout` API and the CLI `dg optimize` command. The preview is not applied; six still retain font-size warnings and one gains collision/crossing warnings.
- 5 specialized cases (`orgchart`, `gantt`, `wbs`, and both `git` cases) have at least one larger or `raw` target that clears the severe finding under `qualityReport` and CLI `dg quality`. The `raw` result is measured at natural scene width and is not Google Docs placement proof; it still needs host placement, zoom, or manual splitting.

## Residual issues

- Down-direction improvements require explicit source edits and semantic-baseline review before application.
- Six down layouts still have font-size warnings; `model/dense-marketplace` also gains collision and crossing warnings.
- Specialized cases still need a larger/raw placement or source simplification for the Docs target; `raw` is natural-size evidence only.
- No visual inspection or real host insertion has been performed.

## Release status

- `nonregression`: baseline 104/104, 17 severe, 255 warnings unchanged.
- `remediationPreview`: 12 layered and 5 specialized cases have supported previews.
- `hostAcceptance`: not run.
- `releaseAccepted`: false.

## Core bug candidates

None. If the release check reports a candidate, investigate `packages/core/src/optimizer.ts`, `packages/core/src/draw.ts`, and `packages/core/src/quality.ts` in a later slice; do not edit them from this acceptance slice.

## Evidence status

Tested:

- Full corpus comparison against the committed baseline.
- Core `qualityReport` and `optimizeLayout` public APIs for every severe case.
- CLI `quality` and `optimize` public APIs for the severe cases.

Not run:

- Visual inspection of rendered output.
- Real Google Docs, Confluence, Notion, or GitHub insertion.
- Controlled optimiser CPU/memory profiling. Three anonymous production renders have matched Worker CPU telemetry (see `docs/operations-v1.md`), but these do not measure the gated optimiser or peak memory.
