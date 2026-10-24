# Publishing dashboard and release checks — 2026-10-24

This continues the user's instruction to progress automatically from completed OpenCode tasks into the next work. Starting commit: `22012f4`. Implementation uses local OpenCode Go Claude Haiku 5.5 and GPT-6 Luna; Codex reviews, verifies and makes focused GitHub commits. No Artifact tools or Remote Control are used.

## Implemented and reviewed

- `b5c564c`: physical text-size/readability correction. CSS px are converted to pt at placement scale; print content margins/height and textless scenes are included. Historical evaluation records remain historical.
- `dc6bdf8`: protected publication draft HTTP routes, bounded snapshot metadata listing, private-page spelling normalization and local dev-login origin checks. The API worker stalled during broader verification; Codex stopped only that identified process, retained its changes and independently verified them.
- `063217b`: responsive React draft dashboard, private user/diagram query keys, library navigation and loading/error states. Fresh review found two pending-form problems, both corrected by OpenCode. The reported cached-access finding was already addressed by a synchronous error check in the then-current source; its regression test was retained. Deliberate validation, cap and conflict messages are useful; unexpected server errors stay generic.
- The focused security review found no high/critical issue in its scope. Its two low findings were fixed locally. Codex rejected its session-cleanup claim after inspecting migration 0005 and existing tests: session rows are already capped and expired rows are removed on issuance. See [the scoped report](../docs/security/2026-10-24-prelaunch-review.md).
- `612152b`: a 104-case regression corpus now covers all 26 kinds, with four distinct scenarios per kind (31 reused sources, 73 authored). The deterministic runner records semantic/SVG fingerprints, dimensions and quality counts. Source boundaries, symlink aliases, nonfinite geometry, legitimate NaN/Infinity labels, meaningful hashes and improvement-friendly baseline checks have review regressions. Read [corpus usage](../evals/quality-corpus/README.md).
- Triage recorded 18 initial severe findings under the historical renderer-1 count. The current accepted baseline (renderer 2, commit `68dd6e0`) is 17 severe findings and 255 warnings. Geometry-only direction probes improve twelve layered-graph cases but are not visual proof; no fixtures, thresholds or baseline were rewritten. [Triage details](../docs/quality-corpus-triage.md).
- `a137010`: font findings now identify bounded, deterministic role/text examples and known owner IDs, including ownerless markers and tied minima. This helps agents choose the labels to edit; it does not fix layout or remove the historical 18 severe findings and 258 warnings (current accepted baseline: 17 severe findings and 255 warnings).

## Verification

Final combined local suite: **80 files, 1,068 passed, 23 skipped** using `pnpm exec vitest run --maxWorkers=2 --testTimeout=15000 --hookTimeout=30000`. Root/web/cloud typechecks pass. Corpus-focused checks pass 23 tests; focused quality/metrics/preset checks pass 44 tests. Earlier unbounded concurrent runs exceeded the original 5s fixture setup budget; assertions were not relaxed or skipped. Bounded workers and explicit setup time allowed complete verification.

The isolated-browser smoke checks latest/private-dark-pinned drafts, 390px overflow, deleted-capture unavailability, delete confirmation, anonymous private API/page denial and foreign-origin local-login denial. Reference screenshots use synthetic local data under `docs/product/references/`. The reference and web builds and production Worker dry-run passed. The refreshed smoke passed in a fresh headless Brave/Chromium context after using the installed browser executable; the previously cached test-browser path was absent. Production OAuth and third-party applications are not exercised. The existing large editor bundle warning remains; a performance gate is not claimed.

Local migrations through 0009 were applied only to `/tmp/dg-v1-test-state`. No remote migration, deployment, public sharing, third-party enrollment or real credential read occurred.

## Remaining release work

Production publishing remains off. C1/C2 actual host delivery, credential/origin policy, authenticated private third-party embeds, refresh/expiry and generalized orphan reconciliation remain separate work. The current dashboard plans destinations and every draft reports `published:false`; it never claims publication success.

The corpus establishes a regression baseline, not universal readability or visual/semantic correctness. Real destination insertion/readability, performance and browser/accessibility matrices remain release gates. Layout optimization is a separate P1 task. OpenCode implementation continues in bounded tasks while Codex reviews and verifies each result.
