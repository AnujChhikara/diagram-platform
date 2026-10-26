# V1 release execution

Approved sequence: readability/optimization; managed publishing and private access; real destination validation/first integration; release checks; deployment followed by expansion.

Baseline: f885a2e. Existing main checkout and focused GitHub pushes remain authorized. OpenCode performs implementation/review; prefer free GLM 5.3 Flash and DeepSeek V4.1 Flash until their quotas are exhausted. Both are currently capped; the explicitly free Beam model is the fallback. Paid Go is not being used. Codex coordinates, verifies, and commits. Do not touch unrelated .agents/ or .codex/.

Current consolidated status: [V1 status — 26 October 2026](../../v1/16_CURRENT_STATUS.md). Incremental UI releases continue; full P0 acceptance remains open.

## Execution ledger

| Phase | Status | Exit evidence |
|---|---|---|
| 1. Readability and deterministic optimization | Implementation complete locally; reviewed tree rendering shipped October 24; optimizer production exposure remains gated | Unchanged semantic corpus; measured improvement without relaxed thresholds; inspected outputs; API/UI/agent access and truthful unresolved cases |
| 2. Managed publishing/private access | In progress: capture identity, token crypto and current-access policy reviewed; private registry reviewed and deployed behind disabled publishing; public creation/read helpers implemented internally; refresh/reissue, secured transport/viewer/dashboard pending | Delivery lifecycle, ACL/revocation, secure credential boundaries, retries and stale state; no draft presented as published |
| 3. Destination validation/first integration | Pending | Real host samples and refresh/repair evidence; any necessary OAuth/install decisions made explicitly |
| 4. Release review | Pending | Accessibility, performance, security, operations/restore evidence; release gates resolved |
| 5. Deploy P0, then expansion | Full P0 pending; incremental UI/Sonner release deployed October 26 from ae0fcf4 with experimental features disabled | Reviewed migrations/rollback, successful release and production smoke; then AI/VS Code/visual editing backlog |

Ruling: preserve existing renderer defaults and all corpus inputs/baselines. Optimization is explicit, deterministic and non-saving; it must retain user pins/constraints and report unsupported or unresolved cases honestly. More raster pixels do not fix displayed text size.

Ruling: use existing preset content dimensions as the placement contract. Do not introduce a second Docs/page sizing system. No provider calls, credentials, host publishing, production migrations or deployment during phase 1.

Ruling: hidden untracked agent configuration belongs to the user; leave it unchanged. No Artifact tools or Remote Control. Never read credential files or .env/.dev.vars/OAuth JSON. Existing local browser tests use disposable profiles and dummy/local data.

## Task 1: shared optimizer

Implement a bounded core API that evaluates baseline plus eligible alternate graph directions against an exact destination preset. Preserve original source and semantic entities, pins/ranks, legacy rendering, and deterministic tie ordering. Use before/after quality, smallest placed text, and constraint explanations. Never claim unsupported specialized kinds were optimized. Reject/stop unsafe complexity. Provide meaningful regression and corpus evidence, no corpus baseline rewrites. Follow-on tasks expose the verified contract through API/UI/MCP/CLI.

## Task 2: publishing gap assessment

Read-only audit against C1/C2/C3 and PUB-03..05/10; identify smallest real vertical delivery slice, safe private-host auth and revocation design, unresolved provider prerequisites, and exact tests/schema work. Recommendations are not implementation or completion evidence.

## Task 3: compact file-tree readability

Ruling: the optimizer preserves default layouts, but a separately reviewed tree-only renderer improvement is authorized by phase1's readability goal. Use a compact outline for tree; preserve every node/parent relation/label/style and leave WBS/orgchart unchanged. Source/language semantics remain unchanged. Version the renderer output change. Before captures exist for all four tree cases under /tmp/dg-tree-before. Do not rewrite baseline files before controller visual review; then record only reviewed tree/output-version differences, never lower thresholds or remove corpus cases.

## Verified phase-one progress

- Shared optimizer reviewed and committed (61a59aa, 6d064f4), including fixed-height/unbounded placement regressions.
- Tree-only outline repair reviewed and committed (68dd6e0); renderer2. All four tree images inspected at exact export placement, all 104 semantic hashes unchanged; 100 non-tree SVG hashes unchanged. Reviewed baseline now 17 severe findings; optimizer recommendations can additionally clear 12 graph cases when explicitly accepted, not by default.
- Combined verification: 97 files, 1,239 tests passed, 23 skipped; all typechecks passed. No production deployment.
- CLI/local MCP read-only integration passed review and 86 focused tests. The web check/apply flow is implemented and passed focused component/integration tests plus an isolated local browser smoke; cloud API integration passed earlier review. The production flag, real Workers profiling and the other four release phases remain pending.

## Hosted optimizer review

Read-only draft and saved-diagram APIs, remote MCP and explicit direction-edit schemas passed independent re-review. Hosted budgets are 100 declared nodes, 120 relations, 1,500 scene items, 500 aggregate record fields, 64 files and 256 KiB source/body. Source ACL precedes saved-request body parsing; entry/import byte budgets precede R2 text reads. Local CLI/MCP retain their core advisory limits. No source/revision/capture writes from a check. Final combined verification: 103 files, 1,314 passed, 23 skipped; all typechecks passed.

Release gate remains open: profile actual Workers CPU/peak memory at the chosen budgets before production exposure. Production optimization defaults off. The web dialog now compares the immutable draft/version and actual preview placement to the default-preset proposal before an explicit source application; the editor rechecks the live source and dependencies at click time. Pixel density does not increase displayed font size. Manual visual review remains necessary for routing/crossings.

## Web acceptance and Worker release limits

The web check/apply flow passed review, 1,327 tests across 103 files (23 skipped), and web type checking. Root/web/cloud type checks passed before the final removal of an unnecessary defensive fallback; the final web type check passed again. A fresh Vite browser against the real local API passed explicit direction application, stale/in-flight close, custom-placement rejection, feature-off and read-only checks. Source application uses the existing editor history/autosave flow; checking alone never saves.

Core reports a resolved numeric content width for every preset, including raw (which also reports natural height). The web mirror and strict CSS placement comparison retain that contract. A proposed missing-width fallback and its synthetic tests were removed after checking the actual core implementation.

An authenticated local Worker functional probe returned successful small/large graph responses and an expected 1,500-scene-item rejection. Its cold timing is not accepted: the driver retried after failing to persist the first result, and its temporary Wrangler version differed from the pinned repo version. CPU time and isolate peak memory were not collected. Production optimization remains off; pinned-runtime cold/CPU/memory evidence and the overall launch-quality gate belong to phase 4. The accepted renderer-2 corpus still records 17 severe findings and 255 warnings; matching that regression baseline does not mean every diagram passes quality.

## Managed delivery foundation

Phase 2 now has reviewed stable capture provenance (migration 0010) and bounded, versioned AES-GCM public-token helpers. New captures bind actual dependency IDs, original workspaces and source digests; legacy captures remain readable but have unknown publication identity. The real renderer/capture test confirms source-free SVGs while private editable bundles remain private. No live managed delivery, public token URL, provider integration or production secret is created by these helpers.

Combined foundation verification: 107 files, 1,379 tests passed, 23 skipped; root/web/cloud type checks passed. The actual-renderer privacy tests were also independently rerun after final assertion/import cleanup. Current-access policy, registry/lifecycle, HTTP/viewer/dashboard and release gates remain open. See the [managed delivery plan](../superpowers/plans/2026-10-24-managed-delivery.md).

## Incremental deployment authorization and October 24 release

The user requested ongoing production updates so reviewed changes can be seen. Incremental deployment is now authorized before the complete phase-five launch, while unfinished features and features with unresolved exposure gates remain disabled. This does not mark the full V1 scope complete.

Reviewed source `d25e64d` is live at https://diagrams.madebetter.dev/ after exact-checkout tests (1,379 passed; 23 skipped), all type checks, builds, reviewed additive migrations 0006–0010, and live HTTP/browser checks. Production reports both publishing and optimizer capabilities disabled. See the [release record and rollback](../releases/2026-10-24-reviewed-incremental.md). Current-access policy was separately reviewed and committed as `65e50fe` with 25 focused tests; it is not part of that deployed source revision.

Private registry acceptance: `047b2d3`, independent review passed, full suite 1,440 passed / 23 skipped and all type checks passed. The reviewed backend and migration 0011 are now deployed with publishing off; public-link work is in progress locally. See [private backend details](../../v1/13_MANAGED_PRIVATE_DELIVERIES.md).
