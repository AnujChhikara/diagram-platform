# V1 status — 26 October 2026

The product foundation is in production: Google sign-in and protected editor/library/account routes; 26 diagram kinds, reusable models, live validation and SVG/PNG export; cloud-saved personal diagrams and history; external-agent/MCP tools; 20 new saved diagrams and 1,000 saved edits per day; paid-entitlement checks for team workspaces; and the home/Agents/Templates/Integrations/Privacy/Support UI. The current home-only mountain footer, dark theme and Sonner notifications are deployed. See [product.md](../product.md) for the feature reference.

## Implemented and verified in source

| Area | Current result | Limit |
| --- | --- | --- |
| Managed publishing | Authenticated create/list/detail/refresh/reissue/revoke transport, separate drafts, source-free public and private viewers, dashboard lifecycle panel, and D1/R2 cleanup with scheduled five-minute reconciliation | Production publishing gate is off; no real-account lifecycle acceptance yet |
| Delivery security | Current-access checks precede public/private SVG response and conditional 304; public tokens are hashed and encrypted for owner recovery; private viewer uses a session and grants read-only access appropriately | Real browser/session and host checks remain |
| Cleanup | Migration 0014, candidate fence, active-reference guard, retries, bounded 48-hour late-upload tombstones, cron and Queue handling | A put after finite retention can orphan an object; monitor backlog and failures |
| GitHub | Reproducible light/dark README SVGs and CI drift check | GitHub Actions run [40291391009](https://github.com/AnujChhikara/diagram-platform/actions/runs/40291391009) passed; renderer accepted the README picture markup; this does not prove other hosts |
| Readability | 104-case release check and supported remediation previews for 17 severe cases | Baseline remains 17 severe and 255 warnings; `releaseAccepted: false`; visual and host insertion acceptance remain |
| Operations | Disposable all-14-migration D1/R2 restore rehearsal passed checksums; initial anonymous render probes matched Worker CPU telemetry | Repeated 100-node render hit Cloudflare `exceededCpu`/503; no production restore, peak memory reading, optimiser budget or load test |
| Security | Scoped independent source review; 54 security tests passed; full repository suite later passed 1,567 tests with 23 skipped | Not a penetration test or actual production OAuth/device certification |

## Production state

Source [`f0e099d`](https://github.com/AnujChhikara/diagram-platform/commit/f0e099d) was deployed as Worker `4531813f-60e3-4aaf-a7eb-31083946ccf6`. Provisioning the two delivery-key secrets then created the currently active Secret Change version `2ed57196-b293-4827-912b-d8690d051629` from the same deployed code. Migration `0014_delivery_cleanup.sql` applied remotely and the five-minute trigger is present. The delivery-key **names** are confirmed; values were not read or recorded. Rollback code version: `dfb3cafa-b56b-44a9-9f59-b1e4d7c7ded8` (source `9327126`); preserve additive migration and cleanup records if rollback is needed.

Post-deploy checks: `/api/health` returned 200; anonymous `/api/me` reported `cloud:true`, `google:true`, `user:null`, `v1:false`, `layoutOptimizer:false`; gated public and private managed-viewer paths returned 404; remote D1 reports no migrations pending. The production V1 publishing and layout optimiser flags remain **off**.

## Launch gates still open

1. **Actual destination acceptance.** Exercise Google Docs/Slides, Confluence and Notion with real host accounts, including insertion, readability, cache/revocation and relevant repair behaviour. GitHub CI and rendered Markdown are complete for the committed example, but do not substitute for these hosts. No automated host integration should be advertised where only export/embed exists.
2. **Readability and render budget.** Resolve or explicitly accept the 17 severe corpus cases with visual/host evidence. Fix or provision an accepted CPU budget for the reproducible 100-node cloud render failure, then run controlled optimiser profiling and obtain peak Worker memory evidence before enabling its flag. The initial three successful render CPU samples are not an optimiser or throughput test.
3. **Real-session and device acceptance.** Verify Google OAuth callback, managed creation/private/public lifecycle and permission loss on the production domain with a real signed-in account. Complete mobile keyboard/touch and accessibility checks. The current browser fixture smoke covers only standalone viewer/dashboard layout.
4. **Operational activation.** Review delivery-key custody and real-account recovery, monitor cleanup backlog/errors after launch, and perform a production-safe backup/restore plan. The synthetic restore rehearsal is a useful ordering check but does not prove a production restore. Explicitly enable the V1 publishing flag only after the gates above are accepted, then run production end-to-end checks.

P1/P2 items such as hosted AI/BYOK prompts, a VS Code extension, host-specific Docs/Notion/Confluence sync, automated billing and real-time collaboration remain outside this initial P0 acceptance.

## Evidence

- [Managed viewer/dashboard](17_MANAGED_VIEWER_DASHBOARD.md), [readability acceptance](18_READABILITY_ACCEPTANCE.md), [operations evidence](../docs/operations-v1.md), [security review](../docs/security/2026-10-26-v1-final-review.md), [GitHub workflow](../docs/github-workflow.md).
- `pnpm test`: 125 files passed, 1,567 tests passed, 23 skipped. `pnpm typecheck`, `pnpm --filter @dg/web build`, `git diff --check`: passed. `node scripts/readability-release-check.ts --json` exited 1 because the release gate is intentionally unaccepted; corpus comparison had no regressions.
