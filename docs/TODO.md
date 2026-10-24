# TODO

V1 work is tracked in [the implementation ledger](../v1/06_IMPLEMENTATION_STATUS.md). Conditional structured edits, quality reports/presets, explicit render captures, a read-only viewer, non-saving candidate previews and a bounded manual layout check/apply are implemented in the repository. New publishing routes remain production-off, as does the layout optimizer's production flag. Next P0 work: a managed publication registry/dashboard and credential lifecycle, real Workers performance profiling, complete privacy/accessibility checks and real-host validation. The corpus still records 17 severe findings and five specialized cases without a direction proposal. These foundations do not mark the full V1 roadmap complete.

What is planned but not built, in rough order. Shelved items wait for a decision from Anuj.

## Released foundation

### Free-plan limits and account dashboard

Confirmed free allowance: **20 newly saved diagrams per day**, with **1,000 saved edits per day** separately. Implement configurable server-side plans, atomic usage accounting, clear reset times and exhausted-limit errors across editor/API/agent/copy paths. Add an authenticated profile/dashboard with available allowance and account settings. Implemented with transactional accounting, account dashboard, bounded requests, account/IP rate limits, storage caps and security review. See `docs/product/account-allowances.md`. Paid checkout remains future work.

### React SPA prepared locally

React + TypeScript routes, TanStack Query, stable shared navigation/auth, editor lifecycle and landing refinements are implemented in this change. The release includes these SPA changes. See `apps/web/README.md` and `docs/architecture.md`.

### Destination-aware export presets (A3)

Implemented preset definitions for A4/Letter portrait and landscape, Google Docs page content width, Slides/PowerPoint 16:9, Confluence narrow/full width, Notion narrow/full width, and GitHub README light/dark. Each preset carries configurable margins, scale, theme, text-size target, background, and transparent-output support. The CLI gained `--preset`, `--transparent`, and `--margin`, rejects unsupported host+format pairs with a clear reason, and prints a quality preview warning when the cloud raster budget forces a downscale. See `docs/exports.md` for the preset table and usage.


### Cloud deploy: live, release sign-in validation pending

The production Wrangler environment targets `https://diagrams.madebetter.dev`. D1 (`diagrams`), R2 (`diagrams-madebetter`), and Queue (`diagrams-jobs`) are provisioned; production database migrations are applied. Local cloud checks cover login/session storage, diagram saves and versions, sharing, rendering, queued thumbnails, and remote MCP operations.

The Worker is deployed at `https://diagrams.madebetter.dev` with production secrets and Google OAuth configured. Public rendering and export rate limits are implemented and tested. Live HTTPS page, health, rendering, access-control, and Google redirect checks pass. Still required: complete a real Google sign-in and exercise production account saves/MCP. This network retained an old negative DNS cache entry at launch; public DNS already resolves the hostname. See `apps/cloud/README.md` for setup and verification details.

### Revision-aware agent writes (B1)

Cloud diagram saves now require an `expectedRevision` (body `revision`/`expectedRevision`, or `If-Match`) for existing diagrams. A stale revision returns HTTP 409 `REVISION_CONFLICT` with the current revision, version and a bounded semantic diff (node/edge IDs and types only — no source text). The remote MCP `write_diagram` tool requires `revision` for updates; missing it returns a deprecation error rather than silently overwriting. A new `preview_changes` tool renders the candidate picture, semantic diff and quality report without spending save allowance. Writes are audited (`actor`, `operation`, `resource`, `revisionBefore`, `revisionAfter`, `result`) and support optional `idempotencyKey`/`Idempotency-Key` for retry safety. See `docs/agents.md` for the updated remote MCP workflow.

### Remote structured edits (B2)

The remote MCP server now exposes `edit_diagram` and `get_capabilities`. `edit_diagram` takes `diagramId`, `expectedRevision`, `operations[]` and an optional `idempotencyKey`; it reuses the local MCP semantic edit engine (`editSource` from `@dg/core`), compiles the result before saving, and returns structured diagnostics for invalid operations without persisting them. Stale `expectedRevision` values return HTTP 409 `REVISION_CONFLICT` with current revision, version and semantic diff. `get_capabilities` reflects per-kind restrictions derived from the kind specs (e.g. no connections in `mindmap`, no pins in `sequence`, fields only in record-style kinds). Successful edits are audited as operation `edit` without storing source content; comments and stable IDs are preserved through edits.

## Shelved

### Google Docs add-on

An Apps Script add-on that inserts a diagram from a `.dg` file or text, stores the source with the image (in its alt-text description or document properties), and updates every diagram in a document at once. This also fixes the one export gap below.

## Known gaps

- **PDF export in the cloud.** The Worker renders SVG, PNG and JPEG; PDF still needs the Node server. pdfkit's browser build could bring it to the Worker.
- **Quality report is a first implementation.** It covers collisions, clipped labels, crossings, whitespace, density, font size at target width, contrast, aspect ratio and page fitting. It does not yet suggest automatic layout repairs or evaluate every kind-specific edge case.

- **Source lost on paste into Google Docs.** Docs re-encodes pasted images, dropping the embedded text. Only the add-on can keep it; until then, keep the `.dg` in a repository and link it.
- **Kerning in embedded SVG fonts.** The font subset has no kerning table, while layout measures with kerning. Lines can come out a pixel or two narrower than measured.
- **`rank same` across groups.** Ranked nodes are aligned after layout, so a node in a group can be pulled away from its siblings.
- **Edge-to-edge overlaps.** The router avoids boxes but not other edges; two re-routed edges can share a stretch of line.
- **Eval prompts that test judgement.** The prompts check facts and readability; more open requests ("explain our deploy pipeline") would test whether an agent picks a good kind and level of detail.

## Next features (cloud)

- **OAuth for the remote MCP server,** so clients that only take OAuth connectors (claude.ai, Claude Desktop without `mcp-remote`) can connect by signing in instead of pasting a token.
- **Team activity and comments:** who changed what in a team, and comments on diagrams.
- **Account export and deletion:** download every diagram as a zip; delete the account and its files.
- **Integration tests for the Worker routes** with the Workers test pool.

## Ideas

- Excalidraw and Lucidchart import.
- A VS Code extension with preview and fixes.
- Themes beyond light and dark (a brand palette per organisation).
- Animated sequence diagrams for presentations.
