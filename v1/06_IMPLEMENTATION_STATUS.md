# V1 implementation ledger

This is an implementation record, not a claim that the proposed roadmap has shipped.

**Current summary (26 October 2026):** see [current V1 status](16_CURRENT_STATUS.md) for the consolidated implemented/gated/pending list. The dated records below are historical; their old migration/deployment statements are superseded by later release records.

## Resumed baseline — 2026-10-23

- Starting commit: `3ef7264`.
- Already committed by OpenCode: conditional writes/audit helpers (B1), remote structured edits (B2), shared quality evaluator and CLI/local MCP reporting (A2 foundation), destination presets in the CLI (A3 foundation).
- Uncommitted handoff: partial render identity/digest code (A1) and public/private interactive viewer (A4).
- Baseline: typecheck passes; tests report 956 passed, 23 skipped, 1 failure in aggregate workspace storage accounting. Partial A1 eagerly reads unrelated source objects during saves.
- Product reference: root `product.md` exists in the baseline; its agent and rendering sections need updating as V1 work lands.

## Rulings

- Continue in the existing checkout to preserve the explicitly requested OpenCode handoff. Do not discard its unfinished viewer work or rewrite the application.
- Implement local P0 foundations first. P1/P2 marketplace integrations, new provider scopes, paid inference and billing remain proposed; no third-party publication or provider enrollment is authorized by implementing this code.
- Private viewer SVG must contain no embedded source and use non-storing responses. Render as an image rather than inserting SVG markup into the parent document.
- Frozen render snapshots are explicit captures, not a full dependency copy on every autosave. Capture only reachable source files, retain the rendered SVG and re-check diagram ACL/share revocation on reads. This avoids charging/storage amplification from ordinary typing and preserves captured dependency content.

## Current work

- A1: finish render identity, immutable captures, dependency-aware cache behavior and ETags.
- A4: finish viewer lifecycle, keyboard/pointer controls and private/public isolation.
- B3: add a non-saving preview with semantic diff and quality report.
- After these: assess remaining P0 publication and release gates against evidence; do not mark proposed integrations complete.

## Completed implementation slice

| Area | Result | Evidence / qualification |
|---|---|---|
| A1 identity/cache | Complete identity hash; reachable dependency digest; renderer-version cache stamps; explicit immutable SVG/source bundles | Core identity tests, dependency update and coalesced-history capture tests. Captures are explicit, not every history revision. |
| A4 viewer | Shared private/public read-only viewer; image-context SVG; fit/zoom/pan/pinch, scoped keyboard, theme, fullscreen/fallback and recovery | React tests and local Chromium smoke at 390px / embedded desktop. Not a full WCAG audit or every mobile browser. |
| B3 candidates | Conditional source/structured preview, semantic diff, diagnostics, quality and sizing report, PNG/SVG; MCP `quality_report`; bounded read-only layout optimizer through local HTTP, cloud HTTP and remote MCP; manual web **Layout check** with explicit `set_direction` apply | Tests verify no source/R2/usage writes, invalid/stale rejection and kind-specific semantic changes. The web Apply rechecks the immutable draft, source and placement at click time and routes through the normal editor save/CAS flow. Hosted profiling and the production flag remain open. |
| B1 retry correction | Request-bound receipts commit with pointer/usage changes | Concurrent identical creates/updates have one result/charge; concurrent different inputs under one key fail. Expired receipt reuse tested. |
| Privacy/retention primitives | Private source-free/no-store images; ACL before 304; public-only framing; explicit public captures tied to current share token | HTTP/SQL tests cover cross-account denial, revocation/rotation, count cap, capture dedup/object ownership. General publication registry is still pending. |
| Documentation | Updated root product reference, agent/cloud guides, current-reference pointer and render/preview contract | Proposed roadmap remains proposed; publication/host integration claims remain qualified. |

The fresh reviewer reported two P2 issues: error/recovery descendants inside an image
role, and PNG fallback theme loss. Both were verified in source and fixed. Browser
inspection additionally exposed inherited grid centering that collapsed the image
viewport; the style was removed and browser smoke now requires a decoded image in
a nonzero intersecting viewport. Screenshots are repository files, with synthetic
test data only; no Artifact or Remote Control was used.

## Verification — 2026-10-23

- `pnpm test`: **75 files passed; 988 tests passed, 23 skipped** (1,011 total).
- `pnpm typecheck`: passed for shared packages, React app and Worker.
- `pnpm build:reference` and `pnpm --filter @dg/web build`: passed. The existing
  large editor-chunk warning remains; this is not a performance-gate certification.
- `pnpm --filter @dg/cloud deploy:check`: passed production Worker dry run
  (about 9.4 MiB upload / 2.4 MiB gzip); no deployment.
- `node scripts/smoke-v1-viewer.cjs` with the installed local Playwright/Chromium:
  passed developer sign-in, source-free private SVG, dark PNG fallback, zoom/key fit,
  dependency ETag invalidation, immutable capture, 390px overflow/visible image,
  anonymous read-only iframe, share revocation, private auth denial and no browser
  exceptions. Fresh context and isolated local D1/R2; no real Google login/host API.
- Fresh review: no P0/P1 finding in the reviewed scope; two P2 findings corrected.
- `git diff --check`: passed.

Browser references: [mobile viewer](../docs/product/references/v1-viewer-mobile.png),
[desktop public iframe](../docs/product/references/v1-embed-desktop.png).

## Remaining V1 launch gates / next work

- C1/C2: a draft registry/dashboard and latest/pinned planning records are now implemented (see the follow-on delivery below). Actual host delivery, credential/origin policies, access modes, expiry and generalized orphan reconciliation remain. A saved draft does not complete publication.
- A2/A3: the representative regression corpus has 104 distinct diagrams across all 26 kinds, renderer 2 and an accepted baseline of 17 severe findings plus 255 warnings. The bounded direction optimizer is implemented and exposed locally/remotely; the web dialog now checks the immutable draft and applies a chosen direction explicitly. Twelve severe layered cases have improving but **unapplied** recommendations, and five specialized severe cases still need larger/raw placement or manual simplification. Real destination insertion/readability tests and real Worker CPU/memory profiling remain; quality evaluator/preset foundations do not prove all placement gates.
- C3/A4: full privacy/accessibility review, actual touch/mobile-browser coverage and
  browser-matrix behavior. Current tests provide focused evidence, not certification.
- Production: apply migrations 0007–0009, deploy, then explicitly enable publishing
  only after the applicable gates. **No production deploy or migration was made in
  this slice.** Existing production publishing availability is unchanged.
- P1/P2 integrations: Google Docs add-on, Confluence macro, Notion-specific managed
  behavior, BYOK/hosted AI, VS Code extension, broader visual edits, billing and
  real-time collaboration remain planned. No external host was enrolled/tested here.

The local Worker uses separate test persistence under `/tmp/dg-v1-test-state` and
is available on `http://127.0.0.1:8787`. Local developer login uses dummy credentials;
production Google/OAuth secrets were not inspected.


## OpenCode Go delegation — 2026-10-24

At the user's request, the C1 draft-registry foundation was delegated to OpenCode
Go **Claude Haiku 5.5**, with a bounded implementation brief and no route/UI/deploy
access. Go DeepSeek Flash was unavailable under the current region policy; privacy
settings were left unchanged. The free DeepSeek reviewer reached its usage limit;
Go **GPT-6 Luna** was selected for an independent read-only review. Codex reviewed the
code and ran verification separately.

Implemented [draft registry foundation](08_PUBLICATION_REGISTRY_FOUNDATION.md):
current diagram ACL on create/read/list/delete, latest/pinned destination drafts,
same-diagram capture validation, deletion-to-unavailable behavior, atomic retry
keys and a database-enforced 20-draft limit. No host URL, credential or share token
is stored, and every draft explicitly has `published:false`. These are backend
functions and migration 0009, not a working publishing dashboard or adapter.

Codex reproduced a pinned-retry bug after snapshot deletion with a failing test;
OpenCode corrected replay ordering without relaxing ACL or new-capture validation.
Independent verification: **76 files passed; 998 tests passed, 23 skipped**;
`pnpm typecheck` passed. Migration 0009 has not been applied remotely. Remaining
C1/C2 delivery/security/dashboard gates above still apply.

Final Go GPT-6 Luna review: no actionable findings; 10 focused tests and cloud
typecheck passed. The implementation and documentation are saved in focused commits.

## Publishing dashboard and quality follow-on — 2026-10-24

Commits `b5c564c`, `dc6bdf8` and `063217b` add correct physical pt measurements, protected draft/snapshot metadata endpoints, local auth/routing hardening, and a responsive React publishing dashboard. Drafts explicitly remain unpublished; production publishing remains off. Current role checks, private cache keys, deleted-pin behavior and pending-form safety are covered by tests and a local browser smoke. See the [delivery ledger](09_PUBLISHING_DELIVERY_PROGRESS.md) for final verification and the [security follow-up](../docs/security/2026-10-24-prelaunch-review.md) for scoped findings and unresolved production checks.

The corpus is a regression foundation, not a visual certification: 104 compile/render cases, four scenarios per kind. The current accepted baseline (renderer 2, commit `68dd6e0`) is 17 severe findings and 255 warnings. An earlier renderer-1 record reported 18 severe findings and 258 warnings; that figure is historical evidence, not the current baseline. All severe findings are below-4pt text after fitting the full view to Docs width. Geometry-only direction probes improve twelve of the seventeen layered-graph cases but do not prove a visual fix; original fixtures and thresholds remain unchanged. Read [corpus usage](../evals/quality-corpus/README.md) and [triage](../docs/quality-corpus-triage.md).

## Export preview and import safety — 2026-10-24

`344860f` adds the protected destination-preview API and raw/format-capability corrections. `7b1f9af` adds bounded import/metadata recovery and browser package/stream cleanup. Final local verification passed **89 files / 1,166 tests**, with 23 skipped, all typechecks, web build and Worker dry-run. Read [the detailed follow-on ledger](10_EXPORT_PREVIEW_AND_IMPORT_SAFETY.md). This milestone does not implement a destination-aware file export or managed publication. No production changes were made.

## Reviewed incremental production releases — October 24

The user explicitly requested ongoing reviewed production updates. Sources `d25e64d` then `047b2d3` were deployed from isolated clean revisions; reviewed additive migrations 0006–0011 were applied. Both publishing and optimizer production capabilities remain off. This supersedes earlier statements that those migrations/deployments were still pending, without changing the historical scope of each earlier slice. Full suite: 1,440 passed / 23 skipped, all type checks passed; live HTTP and 360/390/1,440px SPA/session/header checks passed. See [release and rollback evidence](../docs/releases/2026-10-24-reviewed-incremental.md) and [private managed-delivery backend](13_MANAGED_PRIVATE_DELIVERIES.md). Public lifecycle, HTTP/viewer/dashboard, real host integration, broader release gates and expansion remain pending.

### 25 October 2026: alpine theme and public-create backend

The requested mountain direction is now deployed on the production domain, with existing fonts and the working home diagram retained. Shared product surfaces use the new palette; mobile/desktop and light/dark browser checks passed. See the incremental release log and mountain theme review for exact evidence and fixture limitations.

Managed public creation is accepted as an internal backend slice (explicit acknowledgement, live parent binding, encrypted tokens, bounded expiry); it is not exposed as a completed user workflow. Migration 0012 is applied. Public URL recovery/read implementation is undergoing final checks separately; refresh/reissue, routes/dashboard, actual destination integration and remaining release gates are still pending. Optimizer and v1 feature flags remain off.
