# Managed public viewer/dashboard deployment — 26 October 2026

- App source: `9327126`, including viewer commit `b8cc9d3`.
- Cloudflare Worker: `dfb3cafa-b56b-44a9-9f59-b1e4d7c7ded8`.
- Rollback Worker: `93ab0fdd-697a-49e9-8c95-d86bca02ebb7` (source `7cc1569`).
- No migrations, key provisioning or feature activation.

## Shipped behind the gate

Source-free public managed viewer/page and SVG routes; separate managed website links panel with explicit public consent, pagination, writer-only lifecycle controls, transient URL retrieval, permission-loss cleanup and state reset. Publication drafts and legacy shares retain distinct behavior.

Beam Free authored both slices and all application repairs. Antigravity supplied focused reviews. Codex coordinated, reviewed scoped findings, ran checks, committed and deployed; no paid Go model was used.

## Verification

- 54 focused tests across six files completed successfully after fixture repairs. The final panel-only rerun passed all 15 tests; the other five files had already passed, and only test code changed after their last run.
- Repository TypeScript checks passed; web build and diff whitespace check passed.
- Local browser fixture smoke: managed dashboard mounts with distinct panel and no footer; standalone image viewer mounts with no navbar/footer. Screenshot `/tmp/dg-managed-publishing-04/dashboard-smoke.png`. This is not actual account publishing or destination-host acceptance.
- Production browser checks: health/account capabilities 200; `v1:false`, `layoutOptimizer:false`; managed page/SVG paths return 404 while disabled.
- Focused independent findings were triaged: route escaping and permission-loss behavior repaired. The claim that a terminal hyphen in `[\w-]` is invalid was a false positive; both route patterns accept the same fixed-length base64url handles. Revoked/expired actions are hidden and rejected in handlers; server checks remain authoritative.

## Remaining gates

Durable orphan reconciliation and retention/race acceptance, private managed viewer transport, real-host validation/integration, readability/performance acceptance, broader accessibility/mobile/security/operations review, required key provisioning and deliberate production activation. Do not present this deployment as a complete public V1 launch.

## Continuation

Both CLI workers finished. Briefs, reports, review findings, focused test/build/deploy evidence live under `/tmp/dg-managed-publishing-03/` and `/tmp/dg-managed-publishing-04/`. No implementation remains running. Next bounded slice: durable artifact reconciliation, then private managed transport and consolidated launch acceptance. Any confirmed-free model is acceptable; Beam Free worked in this session.
