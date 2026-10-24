# Preset file exports — implementation ledger, 2026-10-24

This ledger records what the working tree implements, what has been checked and what still gates release. It is not a deployment record. Starting point: `c6bd0a5`, which already contains the CLI source-safety commit. This ledger accompanies the reviewed preset-export changes below.

## Delivered

- **Shared planner and renderer:** `packages/core/src/preset-export.ts` (`planPresetExport`, `presetPlanSvg`, limits) and `renderPresetFile` in `packages/core/src/render.ts`. Exported through `@dg/core` and `@dg/core/portable`.
- **Typed preview:** `packages/api/src/export-preview.ts`. `prepareExport` compiles, lays out and plans once. `presetExportAvailable` gates each runtime, and `presetExportImplemented` reports that gate.
- **Local Node:** `POST /api/export-preview` and `POST /api/export-file` in `apps/server/src/api.ts` and `main.ts`. Supports SVG, PNG, JPEG and PDF.
- **Cloud (V1-gated):** `POST /api/export-file` in `apps/cloud/src/index.ts`, rendered by `renderCloudPresetFile` in `apps/cloud/src/engine.ts`. Refuses PDF with `501`. Allows raster only for cloud-raster presets.
- **Web:** **Export for…** in the editor's Export menu (`EditorPage.tsx`, `pages/editor.ts`). Hidden unless the session is local or signed in with V1 enabled. Includes `ExportDialog.tsx`, `export-client.ts`, `exportSourceBundle` in `shared/deps.ts`, and private query keys.
- **CLI source safety (committed in `c6bd0a5`):** bounded `dg source` reads and preflight output checks, with `apps/cli/test/source-safety.test.ts`.

## Checked

- `/tmp/dg-preset-export-live.log`, real local Worker: Google Docs PNG 1,872 × 696 px; slides 16:9 PNG 2,666 × 1,500 px (cloud pixel budget); A4 SVG 794 × 1,123 CSS px; GitHub README dark SVG 888 × 232 CSS px; raw JPEG `200` with estimate 336 × 464 px (decoded size not recorded). Cloud PDF refused, with usage unchanged.
- `/tmp/dg-cli-safety-independent.log`: 2 test files, **51 tests passed**.
- Fresh Brave browser: dialog opens, a real SVG downloads, editable source defaults off, Escape closes and restores focus, both action buttons have equal height, and the dialog fits 390 px and 320 px widths. Reproduce with `scripts/smoke-export-dialog.cjs` against an isolated local Worker with V1 enabled. Set `DG_PLAYWRIGHT_MODULE` and `DG_CHROMIUM_PATH` when those dependencies are not on the default path.
- Real local Node HTTP: A4 PDF returned `200` with a valid PDF header and 794 × 1,123 CSS px page dimensions converted to PDF points.
- Real local Worker: editable source round-tripped through both SVG and PNG.
- Free GLM review plus Go Haiku reproduction found two dialog issues: a generic loading label and duplicate close callbacks when the component stays mounted. Loading now exposes status text outside the busy preview, and dismissal is idempotent. Real Brave confirmed one callback and restored focus on close, Escape and Cancel. Focused web tests: **26 passed**.
- Reproduce the isolated Vite/local-API browser check with `node apps/web/scripts/vite-dev-smoke.mjs` from the repository root. It uses the same `DG_PLAYWRIGHT_MODULE` / `DG_CHROMIUM_PATH` settings as the export smoke, creates its own API and Vite instances, disables mock cloud for the check, and closes them afterward.
- Development-mode follow-up (`8137374`): editor colour controls now import `@dg/render/theme`, which avoids loading SVG/font code in the browser. A fresh Vite server with mock cloud explicitly disabled passed the real local-API editor/export smoke, including 390 px and 320 px layouts and an actual SVG download.
- Browser review found and fixed a `Buffer is not defined` crash from the portable barrel. The dialog now imports the browser-safe `@dg/core/presets` subpath, without a Buffer polyfill.

## Contract notes

- **Canvas:** raw uses natural size. Presets draw onto their fixed canvas (for example A4 794 × 1,123 with 72 px margins), or grow in height if unfixed. Content is scaled down, never enlarged, and centred. Raster density is then capped by the pixel limits, with a warning.
- **Limits:** SVG 8 MiB; raster or PDF 32 MiB (`413`). Local raster 25 M pixels and 8,192 px per side, or the preset's lower cap. Cloud raster 4 M pixels and 8,192 px per side.
- **Cloud availability:** SVG where listed by the preset; PNG and JPEG where listed and cloud-raster enabled; never PDF. Print presets are SVG-only in the cloud.
- **Dialog defaults:** raw, PNG, theme from the preset, **source off**, fonts on for SVG. Download requires an exact matching preview.
- **Legacy CLI sizing is separate.** `dg export --preset` and `dg render --preset` use `resolvePreset` and `qualityPreview`. They do not call `planPresetExport`. Only PDF uses preset page size and margins. Same preset id, different pixels from the dialog.

## Known differences and follow-ups

- Legacy CLI output differs from dialog files for the same preset (above). Decide whether to converge; until then document the difference.
- CLI unsupported transparency was reproduced and fixed in `ebc1f15`: it returns usage exit `2` without writing output. CLI and extraction tests: **53 passed**; combined TypeScript checks passed again.
- `dg import` and other CLI commands still read inputs without the 32 MiB pre-read check. This was the "CLI image pre-read" follow-up in the [import-safety ledger](10_EXPORT_PREVIEW_AND_IMPORT_SAFETY.md). That ledger is historical and is not edited.

## Remaining gates

- [x] Full suite: **94 files passed, 1,218 tests passed, 23 skipped** after the browser-boundary, CLI usage and dialog review fixes. Root, web and cloud TypeScript checks passed.
- [x] Typecheck and web build for the combined working tree. The follow-up browser-boundary fix removed the large editor chunk and font-module externalization warnings from the current build. Editor JavaScript fell from about 1,558 kB (484 kB gzip) to 126 kB (41 kB gzip); the largest remaining chunk is about 285 kB. These bundle measurements do not replace host performance testing.
- [x] Local Node `/api/export-file` live probe, including PDF.
- [x] Browser check of **Export for…** in signed-in isolated cloud Worker.
- [x] Separate local Node editor browser pass, using real local API handlers and built frontend assets.
- [ ] Real host validation: Google Docs, Slides, Confluence, Notion and GitHub.
- [ ] Performance and accessibility checks for dialog interaction and large raster outputs.
- [ ] Decision on CLI convergence with the canvas planner.
- [x] Reviewed backend (`501295f`) and React dialog (`03b16c2`) committed and pushed.
- [x] Production Worker dry-run passed; this does not deploy the app.
- [ ] Production deployment. Production V1 publishing stays off until its own release gates pass.

## Not claimed

Production deployment, real host insertion, performance completion, cloud PDF, source-hiding through a shared link, and any universal legibility guarantee.
