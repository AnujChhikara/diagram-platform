# dg V1 — Agent Implementation Work Orders

**Use with:** `00_CURRENT_PRODUCT_REFERENCE.md`, `01_V1_PRODUCT_REQUIREMENTS.md`, `02_TECHNICAL_ARCHITECTURE.md`. Status: **BACKLOG / proposed**. Never claim a ticket is implemented because it appears here.

## Working protocol for each coding agent

1. Inventory relevant files, routes, tests, migrations and current behavior; cite concrete source paths in plan/PR.
2. Write a short ADR for anything involving stored schema, external APIs, public contracts or security.
3. Implement a vertical slice behind a flag if externally visible; no silent data migrations.
4. Add unit + integration + E2E tests and a user-documentation entry. Preserve old behavior and import/export compatibility.
5. Run checks applicable to touched packages (test, lint, typecheck, build, Cloudflare dry-run) and report exact commands/results.
6. Produce a PR summary: scope, behavior before/after, screens, tests, security considerations, migration/rollback, remaining risks.
7. Stop and flag decisions needing approval (OAuth scopes, data exposure, pricing/provider cost, account deletion, new public endpoints, destructive migrations).

## Dependencies / critical path

```
A0 baseline + gates
 ├─ A1 render identity → A2 quality engine → A3 export presets → A4 viewer
 ├─ B1 revisions → B2 structured remote edit → B3 agent preview/diff
 └─ C1 publication schema + ACL → C2 publishing API → C3 integration adapters
                                             ├─ D1 Docs
                                             └─ D2 Confluence
 A3+B3+C2 → E1 hosted AI generation → E2 smart edits
 A3+B2 → F1 VS Code extension
```

## Epic A: Rendering and publishing foundation

**A0 — repository baseline/tests (P0, 2–4 engineer-days).** Inspect implementations, enumerate kind support and live endpoints, add architecture map, lock benchmark fixture corpus and visual golden assets. **Done:** documentation accuracy confirmed against code; baseline test failures explicitly recorded; no unreviewed assumptions.

**A1 — render identity and immutable snapshots (P0, 3–6d).** Establish source/dependency digest, renderer version, deterministic option hash; cache by full render identity. **Done:** dependent model change invalidates `latest` and not `pinned`; tests for conflicting cached jobs and stable ETags.

**A2 — quality report evaluator (P0, 5–10d).** Detect collision, clipping, min visible font, dense layouts, crossings/whitespace; expose CLI/API/MCP report. **Done:** fixed fixtures and deterministic messages, evidence positions and severity; no false claim of perfect layout.

**A3 — document-aware presets (P0, 4–8d).** Build target presets/export preview including scaling, fonts and raster-cap diagnostics. **Done:** Docs/Letter/A4/Slides/Confluence/Notion/Git presets verified with host samples; unsupported formats disabled clearly.

**A4 — standalone embed viewer (P0, 5–9d).** Responsive SVG viewer, zoom/pan/fit/fullscreen, responsive sizing, keyboard/touch and auth-fallback states. **Done:** public and private data paths tested separately, source exposure warnings, WCAG review and visual QA.

**A5 — layout optimization (P1, 8–15d).** Safe orientation/spacing/crossing improvements preserving pins. **Done:** reduced severe defects in benchmark; same input always same output; explicitly logged unfixable warnings.

## Epic B: Agent correctness

**B1 — revision preconditions (P0, 4–7d).** Extend remote MCP conditional source writes and compatibility plan. **Done:** true read→concurrent write→stale write returns 409, audit, unchanged saves remain free, ACL tests.

**B2 — remote structured edits (P0, 5–10d).** Reuse local MCP semantic edit engine in remote surface; operation capability discovery. **Done:** comment preservation, stable IDs, all supported operation tests, invalid edits not persisted.

**B3 — preview, semantic diff and quality (P0, 5–9d).** Pure preview endpoint + SVG/PNG + quality + semantic diff; no save count. **Done:** before/after evidence, idempotent preview, 64-file/request bounds enforced, access checked.

**B4 — client setup/eval harness (P1, 3–6d).** Integration guides and smoke test verified versions; expand 52-prompt eval to repairs and collaboration race cases. **Done:** can run reproducible evaluation, explicit unsupported clients recorded.

## Epic C: Managed publishing core

**C1 — publication registry schema/security (P0, 5–8d).** D1 migrations, credential refs, ACL, idempotency, audit and encrypted connection data. **Done:** isolation tests, migration/rollback, no private token in analytics/logs.

**C2 — publishing API and dashboard (P0/P1, 5–10d).** Create/list/refresh/delete destinations; status current/stale/unknown; manual retry; async queue and backoff. **Done:** no duplicates on retries, revocation respected, errors actionable.

**C3 — deployment/privacy review (P0, 3–7d).** Threat model, private viewer token architecture, source metadata rules, CSP, auth and cache. **Done:** security test suite demonstrates no cross-team reading or source extraction.

## Epic D: Real destination integrations

**D1 — Google Docs add-on MVP (P1, 10–20d + approval variability).** Sidebar list, insert PNG and linked source, store image IDs, explicit `ReplaceImageRequest`, document/tab repair. **Done:** end-to-end in real Docs test accounts, clear scopes, removal/permissions case, no automatic-updating claim. Deployment/review time not included in engineering-day figure.

**D2 — Confluence Forge macro MVP (P1, 10–20d + approval variability).** Install, associate authorized diagram, responsive authenticated viewer, re-fetch latest, static fallback. **Done:** multi-tenant permission tests, install/uninstall, denial and revocation correctness, production-like e2e.

**D3 — Notion + Git docs recipes (P1, 3–8d).** Embed fallback policy, copy Markdown, asset checks in CI and clear limitations. **Done:** sample working Notion page and GitHub repo, no misleading live-refresh claim.

## Epic E: AI authoring

**E1 — opt-in BYOK generation (P1, 7–14d).** UI, model interface, schema-guided typed output, bounded repairs, previews, attribution, privacy/cost disclosure. **Done:** working prompt→render→accept→save, security tests, model failures graceful, no save without user approval.

**E2 — natural-language edits (P1, 5–10d).** Translate commands into structured ops with revisions. **Done:** change preview, unsupported-kind feedback, deterministic fallback to source editor.

**E3 — evidence-based repo diagrams (P2, 12–25d).** Start only with bounded manifests (Compose/K8s/Terraform/SQL). **Done:** every auto-inferred node/edge lists provenance, hallucinations marked, user approves sync.

## Epic F: Authoring and teams

**F1 — VS Code extension (P1, 8–15d).** Preview, diagnostics, source jump, export, MCP onboarding. **Done:** installable extension with macOS/Linux/Windows test plan; same core parser as CLI where possible.

**F2 — visual inspector and gestures (P1, 8–16d).** Element select→source mapping, edit properties, add/connect/delete for flow/architecture/ERD first. **Done:** undo, formatting preservation and semantic errors reflected in editor; unsupported kinds opt out explicitly.

**F3 — semantic changes/review (P1/P2, 6–12d).** Node/edge-level diff and approval metadata. **Done:** rename vs delete/add recognized by stable ID; reviewer can link to historical version.

**F4 — team collaboration (P2, 12–25d).** Comments/activity then multiplayer only after conflict UX is stable. **Done:** concurrency and ACL tests, presence does not imply document edit permissions.

## Suggested scheduling and parallelization

- **Sprint 0:** A0, security ADR for C3, Google/Atlassian feasibility spike; measure existing renderer.
- **Sprint 1:** A1 + B1 + C1 in parallel, no overlapping D1 migrations without coordination.
- **Sprint 2:** A2 + B2 + C2; align typed quality/error contracts.
- **Sprint 3:** A3 + B3 + A4; complete P0 gate.
- **Sprint 4–5:** D1 and D2 with isolated host adapters; F1 in parallel; C2 dashboard.
- **Sprint 6+:** E1/E2, F2, semantic review, A5; then prioritize P2 based on usage.

Estimates are coarse engineering-day planning ranges, not a promise or calendar schedule; platform marketplace approvals and integration testing can dominate elapsed time.

## Template: agent task briefing

```
You are implementing ticket [ID] for dg.
Read README, current product reference, V1 PRD and technical design.
First inspect actual source and report existing related functionality; never assume absent.
Implement ONLY [ID] using existing shared parser/layout/scene/ACL patterns.
Deliver: source changes, migrations (if needed), automated tests, manual validation steps,
user-facing docs, backward-compat notes, security analysis and rollback plan.
Acceptance criteria: [paste exact lines from ticket and PRD].
Do not add direct third-party token exposure, stale-overwriting writes or claims of live Docs images.
Do not ship unreviewed destructive migrations or new public sharing semantics.
```

## Definition of done — universal checklist

- [ ] Product requirement, visible UX, empty/error/offline/auth states satisfied.
- [ ] Security: ACL, tenant isolation, auth tokens/scopes, rate/body limits and privacy review.
- [ ] No malformed input crashes or silent lossy conversion; diagnostics actionable.
- [ ] Structured update produces valid and stable source, deterministic render.
- [ ] Unit, integration, e2e and cross-runtime tests for touched behavior.
- [ ] Accessibility keyboard, contrast, screen-reader labels and responsive UI.
- [ ] Performance/telemetry and cost considerations documented.
- [ ] Migration forward/rollback and feature flag documented where appropriate.
- [ ] Docs, example snippets, changelog and integration limitation matrix updated.
- [ ] Product/copy release-status matrix updated before launch.

## Coordination controls

One owner per cross-package contract. Require design review for shared `Scene`, source AST, D1 migrations, authentication and public API. Run cross-package CI for PRs changing core; freeze schema during extension/integration release candidate. Record decisions in `05_RESEARCH_AND_DECISIONS.md` and request approval for unresolved items instead of guessing.
