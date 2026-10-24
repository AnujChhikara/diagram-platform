# Destination preview and import safety — 2026-10-24

Starting point: `81b83c6`. OpenCode Go GPT-6 Luna implemented the export-preview foundation; Go Claude Haiku implemented import limits, browser cleanup and imported-node bounds. A fresh Luna review reproduced three contract/input defects; OpenCode fixed them and Codex independently verified the result.

## Delivered

- `344860f`: typed `POST /api/export-preview` on local Node and V1-gated cloud, known preset/format validation, compile diagnostics, placement/quality estimates, private cloud guards and no save/usage/queue effects. Raw uses natural dimensions. Vector estimates avoid raster caps. Generic format capability is distinct from `presetExportImplemented:false`: no destination-aware file export is implemented in this milestone.
- Preview node bounds include imports before layout. The 500-declaration bound deliberately includes unused model declarations; under-limit imported views still work. Source/import limits use UTF-8 bytes and request entry keys must be own properties.
- `7b1f9af`: bounded draw.io/embedded PNG decompression, plain-source limits, browser pre-read file checks and streaming cancellation/lock cleanup, strict metadata/chunk validation, safe numeric entities and a portable package boundary. Node and workerd native limit errors map to useful messages.
- Product reference and cloud API notes updated. See the [resource review](../docs/security/2026-10-24-import-resource-review.md) for limits and evidence.

## Verification

Final combined suite: **89 files, 1,166 passed, 23 skipped**, bounded to two workers. Root/web/cloud typechecks and web build passed; Worker production dry-run passed with no deployment. Seven focused files passed 87 tests after error-copy edits.

Local Worker and fresh browser probes verified valid imports and over-limit rejection. A tiny isolated workerd100-byte-cap probe confirmed its native RangeError shape without allocating a huge bomb. Production configuration, publishing flag and migrations remain unchanged.

The 104-case corpus's historical renderer-1 record reported 18 severe Docs-width font findings and 258 warnings. The current accepted baseline (renderer 2, commit `68dd6e0`) is 17 severe findings and 255 warnings. Temporary visual comparisons show direction changes can improve text at the cost of height. The ER comparison forced a small scene to 624 px, unlike the conservative no-upscale metric, so its caption is not direct validation of that point measurement. No source fixture or baseline was changed, and no universal visual/readability guarantee is claimed.

## Next work

Match destination-aware file output to verified placement and raster budgets, then expose it through a React preset dialog. Do not turn format capability into a working download claim prematurely. Actual host delivery, connection scopes/credentials, private third-party embeds, external insertion verification, performance/accessibility matrices and production enablement remain separate work. The CLI image pre-read size check is a small resource follow-up.
