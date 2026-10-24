# V1 release execution

Approved sequence: readability/optimization; managed publishing and private access; real destination validation/first integration; release checks; deployment followed by expansion.

Baseline: f885a2e. Existing main checkout and focused GitHub pushes remain authorized. OpenCode free models and Go perform implementation/review; Codex coordinates, verifies, and commits. Do not touch unrelated .agents/ or .codex/.

## Execution ledger

| Phase | Status | Exit evidence |
|---|---|---|
| 1. Readability and deterministic optimization | In progress: reviewed shared optimizer complete; tree repair accepted; CLI/local MCP reviewed; cloud/API integration reviewed; UI integration pending | Unchanged semantic corpus; measured improvement without relaxed thresholds; inspected outputs; API/UI/agent access and truthful unresolved cases |
| 2. Managed publishing/private access | Pending | Delivery lifecycle, ACL/revocation, secure credential boundaries, retries and stale state; no draft presented as published |
| 3. Destination validation/first integration | Pending | Real host samples and refresh/repair evidence; any necessary OAuth/install decisions made explicitly |
| 4. Release review | Pending | Accessibility, performance, security, operations/restore evidence; release gates resolved |
| 5. Deploy P0, then expansion | Pending | Reviewed migrations/rollback, successful release and production smoke; then AI/VS Code/visual editing backlog |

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
- CLI/local MCP read-only integration passed review and 86 focused tests; UI/cloud acceptance and the other four release phases remain pending.

## Hosted optimizer review

Read-only draft and saved-diagram APIs, remote MCP and explicit direction-edit schemas passed independent re-review. Hosted budgets are 100 declared nodes, 120 relations, 1,500 scene items, 500 aggregate record fields, 64 files and 256 KiB source/body. Source ACL precedes saved-request body parsing; entry/import byte budgets precede R2 text reads. Local CLI/MCP retain their core advisory limits. No source/revision/capture writes from a check. Final combined verification: 103 files, 1,314 passed, 23 skipped; all typechecks passed.

Release gate remains open: profile actual Workers CPU/peak memory at the chosen budgets before production exposure. Production optimization defaults off. UI must compare immutable draft/version and actual placement to the default-preset proposal before explicit source application. Pixel density does not increase displayed font size. Manual visual review remains necessary for routing/crossings.
