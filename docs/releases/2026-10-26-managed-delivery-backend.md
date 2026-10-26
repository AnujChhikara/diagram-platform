# Managed delivery backend increment — 26 October 2026

## Deployment

- App source: `7cc1569` (includes backend helper commit `92acc3c`).
- Worker version: `93ab0fdd-697a-49e9-8c95-d86bca02ebb7`.
- Production: https://diagrams.madebetter.dev/
- Rollback Worker: `9e7665ad-0b83-41ce-b29d-649f5427e307` (prior app source `ae0fcf4`).
- No migrations, secrets, feature-flag changes or web asset changes.

## What shipped

Guarded internal refresh/reissue plus seven authenticated management routes: diagram-scoped create/list and delivery-scoped detail/URLs/refresh/reissue/revoke. Routes require the V1 publishing gate. They are **not enabled in production**. Existing public shares and unpublished drafts retain separate semantics.

Beam Free authored application changes and HTTP tests; Antigravity supplied focused review and a fixture-only repair. Codex coordinated, mechanically applied that fixture repair, ran scoped checks, reviewed the route diff, committed/pushed and deployed.

## Evidence

- 79 managed-delivery helper/contract tests passed across four files.
- 17 management-route/publication-route tests passed across two files.
- Worker TypeScript and diff whitespace checks passed.
- Focused independent review reported no blocking findings. This is not complete adversarial or release acceptance.
- Browser-based production checks: health 200, account capabilities 200, `v1:false`, `layoutOptimizer:false`; two new delivery paths returned 404 while disabled.
- Initial Python HTTP probe returned 403; normal browser fetches succeeded. No server change was made for that probe.

## Next and limitations

Source-free managed viewer, dashboard lifecycle controls, durable failed-cleanup/orphan reconciliation, broader race and retention acceptance, actual destination validation, readability/performance gates and final launch review remain open. Existing helper cleanup is best effort; do not claim a durable garbage collector exists. Token/key provisioning and deliberate feature activation remain separate release work.

## Local continuation evidence

- `/tmp/dg-managed-publishing-01/`: first brief, free-model quota failures, successful Beam probe, helper implementation and repair reports, scoped test logs and independent review.
- `/tmp/dg-managed-publishing-02/`: routes brief, Beam reports, tests, review and deploy log.
- Both workers finished; no background implementation task remains running.
- DeepSeek/GLM free attempts returned quota errors; Beam Free worked. Do not infer exhaustion of all free models. No paid Go model used.
