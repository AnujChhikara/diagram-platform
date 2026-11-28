export { compile, normalisePath, type Compiled, type Files } from "./workspace.ts";
export { DOCS_MAX_PIXELS, DOCS_PAGE_WIDTH_PX, DOCS_PIXEL_RATIO, canTurn, layoutDirection, docsScale, layout, paletteOf, sourcePayload, toSvg, type SvgOutput } from "./draw.ts";
export { renderPresetFile, toPng, toJpeg, toPdf, type PresetFile } from "./render.ts";
export { SourceError, readEmbeddedSource, type EmbeddedSource } from "@dg/export";
export { EditError, applyEdits, editSource, type EditOperation } from "./edit.ts";
export { buildReference, iconReference, kindReference, listIcons, listKinds, type IconEntry } from "./reference.ts";
export { ModelError, sourceFromModel } from "./model-io.ts";
export { toMermaid } from "./mermaid.ts";
export { INLINE_ENTRY, InputError, readWorkspace, type DiagramInput, type Workspace } from "./disk.ts";
export { READABILITY_POINTS, layoutNotes, readability, type Readability } from "./readability.ts";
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
export {
  LOCAL_EXPORT_MAX_PIXELS,
  LOCAL_EXPORT_MAX_SIDE,
  PRESET_SVG_MAX_BYTES,
  PresetExportLimitError,
  planPresetExport,
  presetPlanSvg,
  type PresetExportBudget,
  type PresetExportPlan,
} from "./preset-export.ts";
export { qualityReport, type QualityCategory, type QualityFinding, type QualityOptions, type QualityReport, type QualitySeverity, type QualitySummary, type QualityTarget } from "./quality.ts";
export { LayoutOptimizationLimitError, MAX_OPTIMIZER_NODES, MAX_OPTIMIZER_RELATIONS, MAX_OPTIMIZER_SCENE_ITEMS, optimizeLayout, type LayoutCandidate, type LayoutOptimizationLimits, type LayoutOptimizationOptions, type LayoutOptimizationResult, type PlacementQuality } from "./optimizer.ts";
export { dependencyDigest, renderIdentityHash, RENDERER_VERSION, type RenderIdentity } from "./render-identity.ts";
