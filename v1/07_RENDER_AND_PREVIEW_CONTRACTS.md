# Render, capture and preview contracts

Status: implemented and locally verified, 2026-10-23. This is the implementation
contract for resumed A1/A4/B3 work and B1 retry corrections, not a V1 launch claim.
See [product reference](../product.md) and [implementation ledger](06_IMPLEMENTATION_STATUS.md).

## Identity and dependency boundaries

A render identity hashes the diagram ID/source revision, reachable dependency
digest, renderer version, logical preset, theme, output format and sorted options.
Dependency hashing is deterministic across file-object insertion order and ignores
unrelated files. A reachable source change changes the identity even if the root
source/version is unchanged. The renderer version also invalidates older thumbnail
cache stamps; it must be bumped when equivalent inputs would render differently.

Viewer and candidate-preview dependency loading reads one workspace metadata
snapshot and then only reachable source objects, at most 64 files / 4 MiB UTF-8.
Workspace stamps before/after rendering reject concurrent changes. Invalid unrelated
objects do not break a save or get copied into a capture. The latest viewer cache
uses a bounded pointer per theme/source mode tagged with the complete identity;
late cache writers cannot make a mismatched identity valid.

## Explicit frozen captures

Ordinary autosaves retain their existing source history/coalescing behavior. They
do not copy an entire dependency graph. An explicit capture stores the exact SVG
and reachable source bundle in a private R2 JSON object, with its immutable identity
and access-controlling diagram pointer in D1. A frozen theme must be light or dark,
not auto. Images omit source metadata; frozen public page/copy workflows still
disclose source and require an explicit public-sharing choice.

POST `/api/diagrams/:id/snapshots` accepts `{ "theme": "dark", "public": false }`
and returns `id`, `revision`, `viewer`, `svg` and (for public captures)
`shareViewer`. Creation/deletion requires current write permission and same
origin. Read access requires current workspace permission, even after capture.
Public capture creation additionally requires an enabled share link; the record
stores that token's hash. Public reads require the same currently active token.
Share revocation/rotation therefore blocks future origin reads, including 304
checks. Downloaded files and short-lived public caches cannot be recalled.

A stable capture ID deduplicates identical requests. Each attempt writes a unique
candidate object and only the winning D1 pointer owns it; losing attempts cannot
delete a winner's object. D1 triggers cap 50 captures/diagram and 64 MiB total capture
storage/workspace. A serialized bundle is at most 8 MiB. DELETE removes its pointer
and object; diagram/workspace deletion cascades metadata and uses existing queued
render-prefix cleanup. D1/R2 are not a distributed transaction: candidate cleanup is
best effort, and generalized orphan reconciliation remains release work.

## Private/public viewer separation

Private `/view/:id` metadata and SVG/PNG resolve current read ACL. Images are
source-free and `private, no-store`; ETags never bypass authorization. The React
viewer uses an SVG Blob in an `<img>` context, never injected SVG DOM. Request
abort/object-URL cleanup, bounded dimensions, fit/zoom, pointer/pinch, scoped keyboard
controls, fixed-theme snapshots and PNG recovery are shared across private/public
views. Recovery alerts and buttons use group semantics rather than an image role.

Only successful public `/embed/:token` pages allow `frame-ancestors https:`;
localhost adds explicit local HTTP frame origins for development. Other pages,
private routes and revoked/missing embeds retain framing denial. Embed has viewing
controls/attribution only. This does not provide an authenticated private embed,
origin allowlist per publication, recipient grants or host connector enrollment.

## Non-saving candidates and semantic diffs

POST `/api/v1/diagrams/:id/preview-edit` requires current read access, same origin,
`expectedRevision` and exactly one of `source` / `operations`. MCP `preview_changes`
uses the same evaluator, plus PNG or SVG output. `quality_report` evaluates the
current saved source. A source/structured candidate is compiled with its reachable
dependencies; invalid candidates return diagnostics without persisting. Successful
results include `saved:false`, source, semantic diff, diagnostics, quality report,
export-sizing preview, render identity and image/dimensions. They do not write R2,
change source/usage, or publish.

Defaults: preset `google-docs`, light theme. Preset IDs include `github-readme-dark`;
see the CLI preset catalog. Preview evaluates at the preset's content width, but
the returned SVG is the intrinsic diagram image, not a host insertion/managed
refresh operation. Quality reports are heuristic evidence, not an external-host
readability guarantee or a layout optimizer.

Bounds: 100 operations; 256 KiB candidate source; 64 reachable files / 4 MiB source;
500 nodes; 5,000 scene items; 8 MiB SVG. PNG uses the existing 4 MP / 8,192px bound.
Semantic diffs preserve parallel-edge identities and detect field types, chart
payloads, sequence steps and document configuration. Lists truncate at 50 items with
an explicit flag. A stale precondition returns 409 before applying an edit. A
workspace change during evaluation also rejects the preview.

The legacy MCP workspace/name/source selector remains compatible, but derives the
current revision when absent and includes a compatibility notice. New agents should
use diagram ID + revision from their own earlier read. Compatibility is not a
read-to-preview concurrency guarantee.

## Atomic retry receipts

Changed creates/updates commit source pointers, versions, quota usage and the retry
receipt in one D1 batch. Receipt insertion is guarded by the winning candidate
source pointer. Concurrent identical retries return the canonical result and spend
allowance once; conflicting payloads under a live key fail with 409 and roll back
the losing source/usage transaction. Unchanged saves record a receipt without
charging usage. Receipts bind user/key/operation plus a request hash and expire in
24 hours; indexed expiry cleanup runs during subsequent keyed writes. Older receipts
with no request hash remain compatible until expiry. Audit failure logs redact
source and retry metadata. This is not a hosted paid-credit or inference ledger.

## Rollout and verification

New publishing/private-viewer/HTTP-preview routes are local-on and production-off
by default. `V1_PUBLISHING_ENABLED="true"` enables them explicitly; `"false"`
disables them even locally. `/api/me.v1` controls new UI actions. Existing share pages
and upgraded MCP preview tooling are independent of that publishing flag.

Apply additive migrations 0007 (captures) and 0008 (receipt request hash) before
running the new Worker code. Migration 0008 is required for retry code even while
publishing is disabled. Roll back exposure by disabling the flag; preserve captured
objects/tables and receipts rather than dropping data. An older Worker ignores
these additive tables/column. No production migration/deploy was performed for this
implementation slice.

Unit/integration tests use disposable Miniflare D1/R2 instances, exercise real SQL
triggers, concurrency, ACL, revocation, ETags and no-save behavior. React tests check
image isolation, cleanup, recovery, themes and keyboard scope. Browser smoke uses a
fresh browser context against an isolated local Worker. It requires optional
Playwright/Chromium installed locally, or `DG_PLAYWRIGHT_MODULE` and
`DG_CHROMIUM_PATH` pointing to existing installations:

```sh
node scripts/smoke-v1-viewer.cjs
```

Run from the repository against a built local Worker on port 8787 with developer
login available and test-only credentials, **using a separate persistence directory**.
`DG_SMOKE_URL` can select another localhost HTTP origin. The smoke refuses remote
hosts, creates two test files/captures (normal allowances apply), revokes its share,
and writes screenshots under `docs/product/references/`. It verifies decoded images
and nonzero intersecting viewports, not just DOM presence. It does not connect a
user browser profile or enroll any external host.
