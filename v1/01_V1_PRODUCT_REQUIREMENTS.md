# dg V1 Product Requirements Document

**Status:** PROPOSED roadmap, not shipped specification. **Date:** 2026-10-23. **Owner:** Product/engineering. **Baseline:** `00_CURRENT_PRODUCT_REFERENCE.md`.

## 1. Executive intent

Build the one-stop, agent-native diagram workspace for technical and general-purpose documentation. Users should be able to create diagrams from text, visual gestures, existing diagrams, prompts or code evidence; keep a canonical structured source; automatically generate readable versions; collaborate safely; and publish/refresh them in common destinations. Support the practical diagram types people regularly need (the implemented 26-kind catalog is the starting point). Prioritize **reliable, maintainable, portable** diagrams over an unbounded drawing feature list.

**Promise to earn:** *Create once. Embed anywhere. Update where supported.* The stronger *Update everywhere* promise is aspirational until per-host refresh is proven.

### Goals
- G1: Beautiful, legible exports with minimal manual layout cleanup at chosen destination sizes.
- G2: Full useful lifecycle: create → refine → validate → review → publish → locate → update.
- G3: Agent can safely make targeted changes without rewriting whole files or overwriting collaborators.
- G4: Reach widely used documentation products through honest host-specific adapters and fallbacks.
- G5: Keep `.dg` source portable, versionable, inspectable, and independently usable via CLI/local MCP.
- G6: Support team permissions and private publishing appropriate for internal systems.

### Explicit non-goals for V1
- Full fidelity for every BPMN/UML/SysML/ArchiMate notation; general-purpose pixel-perfect vector illustration; a Figma replacement; arbitrary live web widgets inside Google Docs body; autonomous writing of private documents without consent; always-on codebase indexing of every service; guarantees that exported PNG/SVG metadata survives third-party re-encoding.

### V1 release levels
- **P0 / launch gate:** reliable embed/export experience, quality/readability pipeline, secure managed publishing primitives, robust remote agent edits, accessibility and regression tests.
- **P1 / V1 expansion:** Google Docs managed refresh MVP, Confluence interactive macro MVP, hosted BYOK prompt editing, VS Code extension, essential visual edits, semantic diffs and import fidelity improvements.
- **P2 / after V1:** advanced codebase sync, design system/style gallery, real-time multiplayer, broad enterprise provisioning, animations, broader diagram types, private on-prem deployment.

## 2. Personas and jobs to be done

| Persona | Job | Existing friction | V1 success |
|---|---|---|---|
| Backend/infra engineer | Explain architecture, deployment, networking, sequence flows | stale diagrams; manual layout; copy/paste | diagram validated and available in repo + docs |
| AI coding agent / developer | Generate/update diagrams as code changes | vague freehand editing; unsafe file overwrites | machine-readable edits + preview + checks + explicit publish |
| Technical writer | Embed crisp diagrams into Docs/Confluence/Notion | fuzzy images and broken sizing | preset and refresh flow with preserved readability |
| Team lead/reviewer | Trust an architecture change | no provenance or review history | semantic diff, version history, approval pathway |
| Product/operations user | Build flowcharts, journeys, Gantt, charts | steep DSL learning curve | prompt/templates/simple visual edits |

## 3. Current implementation inventory — do not rebuild

**AS-IS:** 26 kinds including reusable `model` and charts (six plots); shared `.dg`/typed-JSON parsing, semantic validation, layouts, icon catalog, SVG/PNG/JPEG and local PDF rendering; cloud PNG Google Docs preset; Mermaid conversion and Mermaid/PlantUML/draw.io/D2 imports (partial); source embedded in SVG/PNG; editor with text diagnostics, node dragging/pins, preview zoom, versioned history and autosave; cloud Google sign-in, personal/team workspaces and public share links; local CLI/local MCP and token-based remote MCP. Cloud PDF, native Docs integration, native AI, live co-editing, VS Code extension and remote MCP structured edits **do not yet exist**.

### Known as-is constraints to preserve/solve
- Cloud PDF not supported; Worker answers 501. Node/CLI export supports PDF.
- Cloud raster max 4MP and 8192px per side; avoid implying arbitrary ultra-high-res bitmaps.
- SVG and PNG source recovery requires surviving metadata. Public shared diagrams expose source and dependencies.
- Remote MCP `write_diagram` does not use read-time revision preconditions. Must fix before multi-agent refresh.
- Cloud accounting is 20 new files / 1,000 changed saves per account per UTC day by default; preview/export does not spend these allowances. Product AI token accounting does not exist.
- No guaranteed collision-free layout; current hints and small-label warnings are advisory.

## 4. End-to-end primary flows

### Journey A: engineer → Google Docs
1. Open existing architecture diagram or generate one; choose **Document → Google Docs / page width**.
2. Show predicted smallest label size and any overlaps; offer `Optimize for document` and view splitting.
3. Select copy PNG / download PNG / insert via add-on if installed; add a return-to-source link and optional caption.
4. If managed, record destination document, tab and image ID/anchor; explicit refresh replaces image via host API after scope/permission validation.
5. If add-on is unavailable, provide documented manual replacement path with no fake auto-refresh promises.

**AC:** rendered text legible at default Docs content width; refresh preserves accessible document context and handles missing/deleted image with a clear repair/reinsert flow; the original document is not modified unless the user authorized it.

### Journey B: architect → Confluence
1. Insert dg macro via Forge app; pick a permitted diagram/version or paste authorized URL.
2. Display a responsive interactive viewer: pan/zoom, fit, fullscreen, inspect labels, accessible keyboard controls.
3. Respect viewer identity, revocation and workspace/team authorization; show safe fallback thumbnail when interactive load unavailable.
4. Viewer fetches updated revision on next load/controlled refresh; never present stale content as current.

**AC:** private diagrams never leak through public unlisted source-bearing routes; macro handles logged-out/unauthorized states and admin uninstall gracefully.

### Journey C: AI coding agent → diagram maintenance
1. Discover supported kinds/schema and current diagram revisions.
2. Request structured operations by stable IDs (add/remove/rename/connect/modify field), tied to `baseRevision`.
3. Validate semantics, render candidate, run layout/readability checks, show semantic diff.
4. Save conditionally only if revision matches, or return 409 with safe rebase/retry guidance.
5. Optionally publish/update destination after explicit user authorization, report destination result and URL.

**AC:** concurrent human edit cannot be silently lost; generated source cannot bypass role limits; unsupported operation receives structured diagnostics.

### Journey D: newcomer → prompt-to-diagram
1. Start from prompt, document excerpt, image (future) or template.
2. System selects kind and produces structured `dg/1` document or `.dg`, grounded by schema examples; prompt is sent only after clear provider/privacy disclosure.
3. Validate, repair bounded times, render, inspect and return source + preview + warnings.
4. User refines in chat, code or visual property pane; saves with version history.

**AC:** no unverifiable claims that generated nodes come from actual infrastructure; no prompts or private code sent to third parties without opt-in.

## 5. Detailed feature requirements

### EPIC PUB — exports, embed, destinations [P0-P1]
- **PUB-01 [P0]:** Destination-aware export presets: A4/Letter portrait and landscape, Google Docs page content width, Slides/PowerPoint 16:9, Confluence narrow/full width, Notion narrow/full width, GitHub README light/dark. Configurable margins, scale, theme, text size, background, transparent output where supported.
- **PUB-02 [P0]:** Download/copy options: SVG (vector), PNG 1x–6x subject to raster caps, PDF through supported runtime, JPEG, Markdown image syntax, canonical viewer URL, responsive HTML embed snippet. UI must disable unsupported host+format pairs and show reason.
- **PUB-03 [P0]:** `viewer` page/iframe SDK with responsive SVG, fit/pan/zoom, pinch/keyboard zoom, accessible toolbar, loading/error/denied/revoked/large-diagram states, dark/light theme and static fallback. Reuse existing renderer; prohibit arbitrary diagram-authored JS execution.
- **PUB-04 [P0]:** Canonical diagram ID and revision addressability; `latest` vs frozen revision URLs; public/private visibility, ETag or content hash, cache invalidation on model dependencies, signing/expiry or authenticated token policies.
- **PUB-05 [P0]:** Publication registry maps diagram and version policy to destination type/id, target element reference, initiating user, workspace, last successful refresh, permissions, errors and timestamps. Support list/retry/disconnect. Never store long-lived third-party tokens unencrypted.
- **PUB-06 [P1]:** Google Docs add-on/sidebar: connect account with minimal OAuth scopes, browse diagrams, insert PNG and source hyperlink, remember image object ID and tab/document IDs, explicitly refresh via `ReplaceImageRequest`, handle no-rights or removed image. Google Docs images are copied on insert; **not live URL images**.
- **PUB-07 [P1]:** Confluence Forge macro with interactive authenticated viewer and admin installation/integration lifecycle.
- **PUB-08 [P1]:** Notion embed and image fallback; explicitly detect whether live iframe embeds work under specific workspace policies. No assumed write access without integration consent.
- **PUB-09 [P1]:** GitHub Markdown/CI recipe: generated SVG committed via `dg check --write`, PR diagram checks and asset refresh; do not assume GitHub Markdown runs iframe scripts.
- **PUB-10 [P1]:** Publishing destination dashboard: status current/stale/unknown/permission-denied, last refresh, revision and one-click republish; event log and audit.
- **PUB-11 [P2]:** Google Slides add-on/managed image refresh, PowerPoint export enhancements, native Word integration and Confluence multiple-image macros.

**PUB edge cases:** host strips source metadata; signed URLs expire; user changes workspace membership; target page moved; document tab changes; image is deleted/replaced; embedding host caches SVG; long/wide graph; fonts unavailable; offline content; account disconnect; diagram share revoked; model dependency deleted; race between render and revision update.

### EPIC VIS — exceptional visual output [P0]
- **VIS-01:** Define `qualityReport` common output: collisions (node/text/edge), clipped labels, crossings, whitespace balance, font size at target placement width, excessive density, contrast, aspect ratio, page fitting and severity/location.
- **VIS-02:** `optimize(targetPreset)` evaluates eligible direction/layout/rank choices and selects deterministic highest-scoring plan; never silently discard explicit pins. Return recommendations when safe optimization impossible.
- **VIS-03:** Provide `fit to document` including min-font threshold configurable (initial proposed target 10–11pt displayed; validate with real users), split-into-views recommendations and stable multi-page export.
- **VIS-04:** Fix highest-impact edge-routing/cross-group overlap cases with golden SVG fixtures. Separate semantic meaning from placement heuristics.
- **VIS-05:** Visual design presets for professional, minimal, colorful, monochrome, dark, technical, presentation; maintain WCAG-readable combinations and deterministic assets.
- **VIS-06:** Export quality preview at final actual placement size, not just a zoomed browser canvas; warn when raster limit forces downscale.

**VIS acceptance:** predefined 100-diagram fixture suite achieves >=95% without severe layout defects under document preset, 100% no text clipping under verified fixtures, deterministic SVG snapshots, reproducible report in CLI/MCP/UI; targets are proposed release gates, not current performance claims.

### EPIC AGT — agent-native reliability [P0]
- **AGT-01:** Remote MCP structured edits equivalent to local supported operations; provide `get_capabilities` reflecting per-kind restrictions.
- **AGT-02:** `write_diagram` supports `expectedRevision`/If-Match; require precondition for updating existing files in new API/tool version. Return diff/conflict details without exposing inaccessible source.
- **AGT-03:** `preview_changes` renders candidate + semantic diff and qualityReport without save charge; agent recommends but does not auto-publish.
- **AGT-04:** Idempotent request IDs for writes/publishing; audit actor, agent token, affected IDs and revision; scoped API tokens and OAuth for suitable MCP clients as later work.
- **AGT-05:** MCP responses include structured diagnostics, code, severity, range, repair suggestions, artifact URL or bounded preview data; cap repetitive repairs; validation is the authority.
- **AGT-06:** Agent skills/examples for Claude Code, Codex, OpenCode, Cursor, Gemini; explicitly label client-specific compatibility as verified only after smoke tests.

### EPIC AI — natural language and evidence [P1]
- **AI-01:** Prompt-to-diagram orchestration selects kind, uses approved templates/schema, generates JSON or DSL, validates, retries bounded repairs, renders quality checks and surfaces assumptions.
- **AI-02:** Follow-up edits target semantic IDs; expose changes preview with accept/reject; avoid whole-file resets by default.
- **AI-03:** BYOK first (provider key held in browser only if security-reviewed, or securely server-side encrypted with explicit opt-in); clear token consumption and provider disclosure. Hosted credits/billing are separate later.
- **AI-04:** Accept pasted Mermaid/PlantUML/D2/draw.io, document snippets and untrusted JSON; imported warnings visible. Screenshot/photo-to-diagram OCR/model pipeline is P2 until privacy/fidelity validated.
- **AI-05 [P2]:** Repo/schema/K8s/Terraform/Docker Compose readers; generate evidence-backed relationships and link each statement to file/line/ref; watch changes with diff/approval instead of silent live rewriting.

### EPIC EDT — approachable authoring [P1]
- **EDT-01:** Unified selection between preview and source by stable ID; highlight selected node in both panes.
- **EDT-02:** Property inspector edits label, icons, style tokens, relationship semantics and notes with undo and AST-preserving patches.
- **EDT-03:** Add/connect/delete using canvas gestures for eligible diagram kinds. Constraints/errors explained in plain language.
- **EDT-04:** Templates, example gallery, keyboard command palette, search across nodes; non-graph kinds retain appropriate specialized editors rather than forcing generic boxes.
- **EDT-05 [P2]:** whiteboard mode/freehand drawings/hand-drawn style; do not compromise deterministic diagram-as-code output.

### EPIC MOD — canonical data and views [P1]
- **MOD-01:** dependency graph of model/view file IDs with actionable breakage warnings before rename/delete.
- **MOD-02:** reusable model library search and cross-view navigation; navigate source of an imported entity.
- **MOD-03:** semantic changeset format: added/removed/renamed nodes/edges/properties, affected views, before/after preview.
- **MOD-04:** generate view proposals from models with explicit capability matrix; no claim every kind supports universal imports.
- **MOD-05 [P2]:** evidence-backed architecture drift checks tied to repo manifests, schema revisions and owner confirmation.

### EPIC COL — teamwork [P0 foundation, P1 review]
- **COL-01 [P0]:** maintain current owner/editor/viewer ACL across every new API/refresh/export route; make private/public behavior obvious.
- **COL-02 [P1]:** comments on diagram nodes/revisions, mentions (opt-in notifications), resolve/reopen, activity feed.
- **COL-03 [P1]:** review state for diagram revisions: draft, review requested, approved; publish rights configurable; version restoration remains supported.
- **COL-04 [P2]:** simultaneous editing with presence and conflict-free strategy after review of current autosave/revision design; initial V1 uses safe conflict UX rather than promising live multiplayer.
- **COL-05 [P2]:** granular organization controls, SSO/SAML, audit exports, retention policies, per-workspace service principals.

### EPIC DEV — development ecosystem [P1]
- **DEV-01:** VS Code extension detects `.dg`, previews, diagnostics, format, export, semantic navigation and agent tool onboarding.
- **DEV-02:** CI validation/visual regression/action examples for GitHub and generic build systems; clear headless exit statuses.
- **DEV-03:** Stable documented REST/SDK APIs with rate/size limits, auth/ACL model, errors, pagination and versioning.
- **DEV-04:** Import/export compatibility report per kind, including lossy feature warnings and fixtures; prioritize quality of Mermaid, D2, PlantUML and draw.io conversions.
- **DEV-05 [P2]:** other editors/extensions, richer interoperable scene formats, Excalidraw/Lucidchart migration tools where legally and technically feasible.

### EPIC OPS — account, billing and reliability [P0 foundations]
- **OPS-01:** usage meters distinguish saves, exports, hosted AI generations, model-provider spend and integrations; maintain current free allowance semantics until new plans approved.
- **OPS-02:** observability on errors, render queue latency, file conversion failures, quality diagnostics, plugin refresh failures and auth denials without storing sensitive diagram content in logs.
- **OPS-03:** account-wide ZIP export, disconnect integrations and delete account/data paths (P1); deletion includes queued asset and third-party refresh metadata cleanup.
- **OPS-04:** documentation, accessibility checks, content/security hardening, abuse/rate limits, incident playbooks and backups/restore verification.
- **OPS-05 [P2]:** self-serve pricing, payments, credits and customer billing portal only after unit economics are measured.

## 6. Suggested screen inventory

- Landing page, pricing explanation, kind gallery, agent setup and developer docs.
- Dashboard/library with search/filter/collections, recently edited and destinations/status.
- Editor: explorer + text + preview, visual selection/property panel, Problems + Quality tabs, publish menu, source inspector, version history.
- Viewer: zoom/pan/fit/fullscreen, accessible labels, revision/status, attribution/link, optional inspect details.
- Publish dialog: target selector, format size preview, URL/markdown/embed, privacy/permission warnings, refresh toggle where supported.
- Integrations hub: connected apps, scopes, installation and disconnection, per-destination sync state.
- Team: ACL, review queue, activity/comments; Agent: tokens/scopes, client config, evaluations/errors; Account: usage/provider/privacy.

## 7. Non-functional requirements / SLO candidates

- Render deterministic for same source, dependencies, options and engine version.
- All writes revision-aware; no silent last-writer-wins updates through new write pathways.
- WCAG 2.2 AA target for new UI; keyboard accessibility, focus states and reduced-motion support.
- No remote dependency fetching in parsing; sanitizer/CSP for SVG and embeds; bounded processing, strict outbound provider allowlists.
- Proposed performance targets (benchmark on representative corpora before commitments): editor first meaningful preview <=1.5s p95 for small diagrams, embedded viewer interactive <=2.5s p75 on typical connection, share/API error budgets <=0.5% excluding invalid inputs. These are hypotheses, not measured baselines.
- Embed and integration usage must respect enterprise privacy: auth on each request, short-lived credentials, revocation and audit events.

## 8. Metrics and release gates

North-star metric: **weekly maintained diagrams published into external workspaces**, not raw diagrams created. Supporting metrics: successful exports by destination, percent refreshable embeds, refresh success rate, median hours from diagram source change to external refresh, quality severe-defect rate, agent update conflict rate, recovered conflicts, AI acceptance, D7/D30 retention, time to first diagram in document.

**P0 go/no-go:** all PUB-01..05, VIS-01..04, AGT-01..03, COL-01, OPS-02/04 pass end-to-end tests; no high-severity access-control leak; Docs static export and interactive Confluence feasibility explicitly validated. **V1 expanded release:** at least one managed refresh integration, prompt generation and VS Code extension usable in production with documentation.

## 9. Dependencies, risks and mitigations

1. **Google Docs host constraints:** image fetched once; managed refresh requires add-on API and object mapping. Mitigate with explicit refresh and separate link-to-source.
2. **Permission leakage:** unlisted sharing exposes source/dependencies today. Use private viewer endpoints and segregated short-lived tokens; block public embedding by default for private teams.
3. **Agent concurrency:** remote unconditional overwrite. Fix expectedRevision before broad remote writes.
4. **Render inconsistency:** SVG subsets/fonts/layout differ across output/host. Golden cross-runtime tests and actual document insertion tests.
5. **Cloud runtime:** PDF unavailable on Worker. Route PDF generation to verified Node worker or defer cloud PDF with clear UI.
6. **Scope explosion:** 26 kinds imply large surface. Prioritize top 8 frequent kinds in initial visual editor and QA fixtures; retain support for others.
7. **Cost/abuse:** model inference and rendering can be expensive. Quotas/rate limits, explicit provider budgets and observability before paid AI launch.
8. **Platform dependencies:** Forge and Google Workspace apps have approval/review, permissions and policy friction. Ship manual export and viewer independently.

## 10. Out-of-scope decisions requiring product owner signoff

See `05_RESEARCH_AND_DECISIONS.md`: final brand naming, hosted LLM provider and billing, whether customer-owned keys are mandatory, first general-user vs developer market, pricing, optional source exposure in exports, private diagram hosting for external document viewers, approval gates for publishing and provider API region/data retention.
