# dg V1 — Technical Design and Integration Contracts

**Status:** PROPOSED implementation design. Validate API names against the actual repository first. Architecture baseline: React/TypeScript SPA, shared AST/scene/SVG renderer, local Node API, Cloudflare Workers + D1 + R2 + Queues; local/remote MCP/CLI. No wholesale infrastructure rewrite required.

## A. Component architecture

```
Sources: editor | visual controls | prompts | repository | MCP | CLI | imports
                  │
                  ▼
   existing parser + model registry + typed JSON schema
                  │
          AST + dependencies + stable IDs
                  │
         validate / semantic edits / revision checks
                  │
          layout optimizer + quality evaluator [NEW]
                  │
      existing common scene → SVG → PNG / PDF*
                  │
   ┌──────────────┼──────────────────────────┐
   ▼              ▼                          ▼
local/CI      cloud storage             publishing [NEW]
             D1 + R2 + Queues       viewer / document adapters
                                        │
                            Docs | Confluence | Notion | Git

*PDF: Node runtime already; cloud Worker PDF unsupported today.
```

**Architectural invariant:** a diagram has one canonical `.dg` or typed source, with deterministic renders for revision + resolved dependencies + theme/options + renderer version. Host-specific exports are derived artifacts, never second sources of truth.

## B. Domain records — proposals, not existing migrations

- `diagram_revision`: existing revision (opaque); expose it as mandatory conditional-write precondition.
- `diagram_render`: `{diagramId, revision, dependencyDigest, rendererVersion, presetId, theme, format, storageKey, contentHash, createdAt}`. Cache by complete render identity, not only diagram ID.
- `publication`: `{id, diagramId, workspaceKey, destinationType, destinationRefEncryptedOrOpaque, selectedRevisionPolicy:"latest"|"pinned", publishedRevision, status, lastSuccessAt, lastErrorCode, actorId, createdAt, updatedAt}`.
- `publication_target`: `{publicationId, hostTenantId, hostDocumentId, hostTabId?, imageObjectId?, macroInstanceId?, pageBlockId?, width?, credentialRef?}`; encrypt secret fields; separate credentials table.
- `integration_connection`: `{id, userOrWorkspaceId, provider, scopes, encryptedCredentialRef, expiresAt, status, lastValidatedAt}`. Avoid storing access tokens in logs or client URLs.
- `audit_event`: `{actor, operation, resource, revisionBefore, revisionAfter, destinationType, result, occurredAt, metadataRedacted}`.
- `semantic_changeset`: `{baseRevision, operations:[{op, targetStableId, payload}], preconditions, summary}`.
- `quality_report`: `{renderIdentity, targetPreset, severeCount, score, findings:[{code,severity,entityId?,bbox?,message,suggestion}], measuredMinFontPt}`.

**Data lifecycle:** ACL check at read/preview/render/update/refresh; deletion removes publication mappings and schedules target invalidation where supported; retained exports outside platform cannot be recalled. D1/R2 not transactional together: follow existing pointer-and-cleanup pattern, idempotent queue handlers, orphan sweeping.

## C. API contract sketches (subject to prefix/versioning review)

```
GET    /api/v1/diagrams/:id/revisions/:revision/render?format=svg&preset=docs-page
POST   /api/v1/diagrams/:id/quality {revision?,preset,options}
POST   /api/v1/diagrams/:id/preview-edit {expectedRevision,operations[]}
PATCH  /api/v1/diagrams/:id {expectedRevision,operations[],idempotencyKey}
POST   /api/v1/publications {diagramId,destination,revisionPolicy,options,idempotencyKey}
GET    /api/v1/publications?diagramId=...
POST   /api/v1/publications/:id/refresh {expectedRevision?,idempotencyKey}
DELETE /api/v1/publications/:id
GET    /embed/:opaqueId [authorization as required]
```

Return error envelope `{code,message,diagnostics?,requestId,retryable?,currentRevision?}`. `409 REVISION_CONFLICT` on stale write, `403 FORBIDDEN` on access failure, `410 REVOKED` for disabled share, `422 RENDER_INVALID` for invalid source, `424 DESTINATION_UNAVAILABLE` for external dependency failure, `429` for rate/allowance. Do not return private source in conflict diagnostic to unauthorized callers. Honor idempotency keys per principal + operation, with a bounded retention window.

Existing remote MCP should gain `preview_edit`, `edit_diagram` and `quality_report`; modified `write_diagram` should require `expectedRevision` for existing files under a versioned contract. Existing tools remain compatible during migration but display deprecation notice and do not silently sacrifice safety.

## D. Rendering/quality subsystem

- Extend shared `Scene` geometry and text metrics rather than parsing generated SVG post hoc where avoidable.
- Apply candidate layout strategies only to eligible kinds: orientation variants, spacing, label wrapping, port routing and rank hints. Respect manual pins and configured constraints.
- `qualityScore = weighted(collision, clipping, legibility, crossings, imbalance, targetFit)`. Explain weights; never hide hard failures inside a blended score.
- Compute **displayed font points** from rendered scene physical bounds at declared document insertion width, not browser preview zoom percentage.
- PDF pagination / split-view: preserve original semantic IDs, add navigable continuation reference, never silently omit relationships.
- Keep renderer deterministic: stable sort/tie-break, seed-free layout or fixed seed, embed font subset consistently, freeze visual snapshots.
- Maintain fixture library across all 26 kinds, with dense multilingual and long-label cases; explicitly report glyph/fallback limitations.

## E. Auth, sharing and private embedding

- Current public unlisted share token is a bearer link; source and dependencies are exposed. **Not safe as default for private internal architecture.**
- Public embed: deliberate published revision policy, clear warning about source visibility if using existing share mechanism, CSP and cache bounds.
- Private embed: host-side OAuth or workspace-proxied viewer backed by short-lived scoped credentials, with ACL revalidation. Avoid placing long-lived account API keys into iframe URLs.
- For Confluence app, associate installation/tenant and user context with authorized diagram access; design for users without dg accounts and cross-tenant isolation explicitly.
- For Google Docs add-on, obtain least-privilege OAuth scopes, secure refresh tokens, allow disconnect and deletion; image insertion URI may need a short-lived publicly fetchable URL because Google servers fetch it. Limit URI lifetime and contents; don't expose source-bearing PNG for private docs by default.
- Use content security policy for generated SVG, sanitize labels/attributes, forbid arbitrary scripts and external URL fetches from user source.
- Prompt/repository ingestion: explicit consent, secret redaction, no provider transmission by default, privacy notice, content retention configuration, immutable audit metadata without payloads.
- Red-team cases: cross-team ID enumeration, expired token replay, macro source URL leak, arbitrary SVG script, malicious imported XML, image bomb, nested model cycles, webhooks SSRF, prompt injection telling the agent to publish private diagrams.

## F. Platform-specific semantics

### Google Docs and Slides
Docs API `InsertInlineImageRequest` fetches image once and stores a copy; changing URL contents does not live-refresh document. Use `ReplaceImageRequest` with recorded image object ID to perform explicit updates; handle tabs and image deletion, preserve dimensions deliberately, warn image effects may be removed. SVG is not directly supported in Docs API insertion; PNG/JPEG/GIF are. Google Slides has different APIs/objects: implement separately after Docs is verified. Add-on must have user-selected doc access and retry/error UX.

### Confluence
Forge macro can render custom interactive content; app is responsible for auth, viewport sizing, lifecycle, access revocation, tenant binding and fallback image. Cache by revision; refresh on viewer reopen/manual trigger. Do not assume users with Confluence access automatically have dg diagram access.

### Notion
Where supported use public/embed URL or synced source link; otherwise offer static image and replacement instructions. Do not promise per-block auto-refresh without Notion API verification and explicit integration authorization.

### GitHub and static docs
Markdown image links to versioned SVG/PNG assets; automatic refresh via repo CI-generated files and pull requests. HTML iframe is not a general README capability. Support dark/light theme decisions and static asset stability.

## G. AI orchestration and safety

Pipeline: `user input → classify intent/kind → retrieve allowed examples/schema → LLM draft typed JSON → validate → bounded repair (max 2–3 attempts) → quality render → show assumptions/change diff → user accepts → revision-guarded save → optional explicit publish`. Users can bypass integrated AI and use external agent/local CLI. Model/provider data transmission, token use and rate limits displayed before call. Guard against prompt injection in source snippets, docs and repository comments; those are data, not privileges.

Model interface: `{provider,model,capabilities,estimatedCost,usage}`; cancellation and timeout; redact secrets; avoid retaining raw prompts unless user opts into history. Tests require negative/security cases as well as happy path.

## H. Observability and rollout

Telemetry without content: parse/render latency by kind/preset, quality failures by code, cache hit, queue lag, image dimensions, external API errors, refresh attempts/results, 401/403/409 rates, large-file rejection and p95 time to first useful diagram. Feature-flag adapters, AI providers and new MCP write semantics. Dual-run visual quality evaluator in observe-only mode before blocking export. Create migrations with rollback/forward repair and idempotent publication refresh.

## I. Test matrix

| Layer | Key tests |
|---|---|
| Model/AST | preserving comments, stable IDs, invalid refs, imported dependencies, per-kind constraints |
| Layout | snapshots, long labels, edge overlaps, pinned layouts, different directions, 26-kind coverage |
| Exports | SVG text/fonts, DPI/page scale, raster caps, private source metadata disabled, cross-runtime parity |
| Agents | stale revision 409, idempotency, ACL, structured edit validity, format preserving, retries |
| Viewer | zoom/pan, 200–400% accessible scaling, narrow/mobile view, revoke/deny, loading and CSP |
| Docs | inserted image identity, explicit replace, target deleted, user scope revoked, tabs, effects/size |
| Confluence | install/uninstall, tenant isolation, permissions, macro refresh, denied/expired sessions |
| Integrations | lost credentials, upstream 429/5xx, retries/backoff, idempotency, destination moved |
| Security | scripted SVG/XML, SSRF, source exposure, cross-team probes, agent prompt injection |
| Reliability | cold start, queue duplicate, stale render invalidation, R2 orphan recovery, migration rollback |

## J. Ownership boundaries

`packages/model/core` own schema/validation/dependencies; layout/scene owns quality and document scaling; cloud owns API/ACL/publications/data; apps/web owns UX; MCP/CLI own contracts and client adapters; integration packages own Google/Atlassian/Notion implementation. One source of type definitions and common error codes; no platform adapter may write source directly to R2 bypassing canonical APIs.
