# V1 status — 26 October 2026

This is the current summary of the proposed [V1 scope](01_V1_PRODUCT_REQUIREMENTS.md). It supersedes older “current work” and deployment statements in the historical ledgers. Implemented code, production availability and launch acceptance are separate states.

## Available product foundation

- React/TypeScript SPA with Google sign-in, protected editor/library/account routes, cached account state and loading states.
- The 26-kind diagram language, reusable models, validation, templates, live rendering, SVG/PNG exports and external-agent/MCP workflows.
- Cloud-saved personal diagrams, history, rename/move, duplicate, share links, search, folder filters and grid/list views.
- Daily allowances: 20 newly saved diagrams and 1,000 saved edits, persistent accounting and layered request limits.
- Team workspaces/member roles guarded by a paid team entitlement. Contact-plan activation is manual; there is no automated billing checkout.
- Home, Agents, Templates, Integrations, account/team screens, Privacy and Support; black/zinc dark theme and home-only mountain footer.
- The current UI consistency/notification slice standardises shared radii, form sizing and dialog padding, and replaces status notifications/browser alerts with one top-right Sonner host. Confirmation dialogs and persistent inline error/retry states retain their purposes. See the release record for deployment evidence.

## V1 foundations implemented, with important release qualifications

| Area | Implemented | Remaining qualification |
| --- | --- | --- |
| Agent editing | Conditional/idempotent writes, structured edits, non-saving previews, semantic diffs, diagnostics and quality reporting | Final production end-to-end release checks still apply |
| Render identity | Dependency-aware hashes/cache stamps, explicit immutable captures and source-free SVG surfaces | These do not complete managed publication or external-host validation |
| Viewer | Private/public share and iframe viewer foundations, fit/zoom/pan/pinch, keyboard controls and fallback | Managed public viewer transport is now implemented behind the gate; private managed transport and full browser/accessibility acceptance remain open |
| Destination exports | Preset planning, preview and file-export implementation, local PDF where supported | Cloud preset UI/endpoints remain behind the V1 flag; cloud PDF is unavailable; real-host insertion/readability acceptance remains open |
| Layout check | Bounded advisory optimisation and explicit direction Apply in local/API/agent workflows | Production optimiser flag is off; real Worker profiling and unresolved corpus cases remain |
| Publication planning | Draft registry, latest/pinned planning records and protected dashboard implementation | Drafts are explicitly unpublished; these are not host delivery |
| Managed delivery | Capture/current-access policy, private registry/lifecycle primitives, public creation, token recovery/artifact-read helpers and internal refresh/reissue operations | Authenticated management transport, source-free public viewer and gated dashboard controls now exist; durable cleanup, private transport and complete lifecycle/release acceptance remain unfinished |

## P0 launch work still required

1. **Finish managed publishing.** Internal refresh/reissue operations now have generation, permission, parent-share, retention and idempotency guards with focused tests; authenticated feature-gated management transport is implemented; complete lifecycle acceptance and adversarial race coverage; management routes, the managed public viewer and lifecycle dashboard are implemented behind the gate. Complete orphan/artifact reconciliation, private managed transport and release acceptance. Keep draft, legacy sharing and managed delivery semantics distinct.
2. **Prove destination behaviour.** Validate real Google Docs/Slides, Confluence, Notion and GitHub outputs, including readability, caching, revoked access, moved/deleted targets and repair/refresh behaviour where supported. Choose and complete the first actual host integration with explicit install/OAuth decisions.
3. **Close readability/performance gates.** The recorded 104-diagram corpus baseline still has 17 severe findings and 255 warnings. Twelve layered cases have improving direction recommendations; five specialised severe cases require a larger/raw placement or simplification. Recommendations are not a claim that the baseline has been fixed. Profile CPU/memory on real Workers before enabling optimisation.
4. **Complete the release review.** Finish the broader security/privacy, accessibility, real touch/mobile-browser matrix, performance and operations/backup/restore evidence. Existing scoped reviews and automated tests are useful evidence, not a full launch certification.
5. **Release gated workflows deliberately.** Confirm migrations/configuration and required delivery-key provisioning, review rollback, then explicitly enable the applicable feature flags and run production end-to-end checks. Routine UI deployments do not satisfy this gate.

## Production feature gates

The latest managed viewer/dashboard increment is deployed from `9327126` (Worker `dfb3cafa-b56b-44a9-9f59-b1e4d7c7ded8`); see [viewer/dashboard release](../docs/releases/2026-10-26-managed-viewer-dashboard.md). The earlier UI/Sonner release remains unchanged.

The public `/api/me` response was checked during this update: `v1: false` and `layoutOptimizer: false`. These flags are intentionally preserved by deployment. Preset cloud export/publishing and optimiser availability must not be advertised as released merely because their source is present in the repository.

## Expansion after the P0 gates

The proposed P1/P2 backlog includes managed Google Docs refresh, a Confluence macro, host-specific Notion behaviour, hosted/BYOK prompt editing, a VS Code extension, broader visual editing and import fidelity, automated billing, real-time collaboration and advanced codebase synchronisation. These are not all prerequisites for the same initial P0 release; prioritise them separately.

## Source of evidence

- [Implementation ledger](06_IMPLEMENTATION_STATUS.md) and [execution phases](../docs/plans/v1-release-execution.md).
- [Preset exports](11_PRESET_FILE_EXPORTS.md), [private delivery backend](13_MANAGED_PRIVATE_DELIVERIES.md), [public creation](14_MANAGED_PUBLIC_CREATE.md), [public read helpers](15_MANAGED_PUBLIC_READS.md).
- [Product reference](../product.md), `apps/cloud/src/features.ts`, `apps/cloud/src/index.ts` and the editor's capability checks.
- [UI/notifications release record](../docs/releases/2026-10-26-ui-notifications.md) for the final revision, checks and deployment evidence of this slice.


## Latest backend increment — managed refresh/reissue

Implemented internal `refreshManagedDelivery` and public-token `reissueManagedDelivery` helpers. Refresh replaces the captured artifact; reissue rotates the public token. Both enforce lifecycle/generation checks and current access; public parent-share changes are guarded. Expiry extensions are capped at 30 days from original delivery creation. Audit operation types now include both actions.

Verification: 79 focused managed-delivery tests passed across four files; Cloudflare TypeScript check and diff whitespace check passed. Beam Free authored implementation and initial tests; Antigravity supplied focused review and the isolated fixture repair. The final focused review reported no blocking findings, but is not full launch/security acceptance.

The first increment added internal helpers; a second increment exposes seven authenticated, feature-gated management routes for create/list/detail/URLs/refresh/reissue/revoke. Mutations use same-origin checks and bounded JSON; listing rejects invalid page sizes. Seventeen HTTP/draft regression tests and the Worker type check passed. There are still no dashboard controls, public viewer, key provisioning or enabled production feature flags. Failed old-artifact deletion is best effort; durable orphan reconciliation remains pending. Next: source-free managed viewer and dashboard integration, deeper race/retention tests and durable orphan reconciliation. New routes stay unavailable on production while V1_PUBLISHING_ENABLED is disabled. See the release record for deployment state.


## Latest viewer/dashboard increment

See [managed viewer and dashboard](17_MANAGED_VIEWER_DASHBOARD.md). The new source-free public viewer and separate dashboard lifecycle panel are implemented but remain gated. The production flag is not automatically enabled by deployment. This closes the basic public transport/dashboard implementation portion of P0 item 1, not the cleanup, private transport, host validation or launch acceptance gates.
