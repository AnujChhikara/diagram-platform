export { compile, normalisePath, type Compiled, type Files } from "./workspace.ts";
export { DOCS_MAX_PIXELS, DOCS_PAGE_WIDTH_PX, DOCS_PIXEL_RATIO, canTurn, docsScale, layout, paletteOf, sourcePayload, toSvg, type SvgOutput } from "./draw.ts";
export { toMermaid } from "./mermaid.ts";
export { READABILITY_POINTS, layoutNotes, readability, type Readability } from "./readability.ts";
export { dependencyDigest, renderIdentityHash, RENDERER_VERSION, type RenderIdentity } from "./render-identity.ts";
export { buildReference, kindReference, listIcons, listKinds, type IconEntry } from "./reference.ts";
export { EditError, applyEdits, editSource, type EditOperation } from "./edit.ts";
export { copyName, moveFile, moveFiles, relativePath, type Moved } from "./moves.ts";
export {
  CLOUD_MAX_RASTER_PIXELS,
  CLOUD_MAX_RASTER_SIDE,
  effectiveScale,
  findPreset,
  isFormatSupported,
  listPresets,
  qualityPreview,
  rasterBudgetScale,
  resolvePreset,
  type ExportFormat,
  type ExportPreset,
  type ExportQualityPreview,
  type ExportSettings,
  type PresetMargins,
  type PresetOverrides,
} from "./presets.ts";

export { qualityReport, type QualityReport, type QualityOptions, type QualityTarget } from "./quality.ts";
