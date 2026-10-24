import {
  compile,
  findPreset,
  isFormatSupported,
  layout,
  planPresetExport,
  qualityReport,
  resolvePreset,
  type Compiled,
  type PresetExportPlan,
  type ExportFormat,
  type ExportPreset,
  type ExportSettings,
  type QualityTarget,
} from "@dg/core/portable";
import { BadRequest, readRenderRequest } from "./index.ts";

export type ExportPreviewRuntime = "local" | "cloud";

export type ExportPreviewFormatCapability = {
  runtime: ExportPreviewRuntime;
  format: ExportFormat;
  scope: "generic-format-rendering";
  renderable: boolean;
  httpStatus?: 501;
  reason?: string;
};

export type ExportPreviewBase = {
  saved: false;
  presetExportImplemented: boolean;
  preset: Pick<ExportPreset, "id" | "name" | "destination">;
  settings: ExportSettings;
  formatRuntimeCapability: ExportPreviewFormatCapability;
  estimateScope: "raster" | "vector";
  estimateNote: string;
};

export type ExportPreviewResult =
  | (ExportPreviewBase & {
      ok: false;
      compiled: false;
      diagnostics: Awaited<ReturnType<typeof compile>>["diagnostics"];
    })
  | (ExportPreviewBase & {
      ok: true;
      compiled: true;
      diagnostics: Awaited<ReturnType<typeof compile>>["diagnostics"];
      dimensions: {
        diagram: { width: number; height: number; unit: "css-px" };
        estimated: { width: number; height: number; unit: "px" | "css-px" };
      };
      placement: {
        unit: "css-px";
        margins: ExportSettings["margins"];
        targetWidth?: number;
        targetHeight?: number;
        contentWidth?: number;
        contentHeight?: number;
      };
      exportPreview: {
        settings: ExportSettings;
        scale: number;
        outputWidth: number;
        outputHeight: number;
        targetWidth?: number;
        targetHeight?: number;
        downscaled: boolean;
        requestedScale: number;
        warnings: string[];
      };
      qualityReport: ReturnType<typeof qualityReport>;
    });

const ALLOWED_FIELDS = new Set([
  "files",
  "entry",
  "theme",
  "background",
  "source",
  "fonts",
  "preset",
  "format",
]);
const FORMATS: readonly ExportFormat[] = ["svg", "png", "jpeg", "pdf"];

type ParsedExportPreview = {
  files: ReturnType<typeof readRenderRequest>["files"];
  entry: string;
  preset: ExportPreset;
  format: ExportFormat;
  settings: ExportSettings;
};

export type PreparedExport =
  | { ok: false; response: Extract<ExportPreviewResult, { ok: false }> }
  | { ok: true; request: ParsedExportPreview; compiled: Compiled; scene: Awaited<ReturnType<typeof layout>>; plan: PresetExportPlan; base: ExportPreviewBase };

/** Parse a bounded export-preview request; overrides such as scale and margins are intentionally absent. */
export function readExportPreviewRequest(body: unknown): ParsedExportPreview {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new BadRequest("expected a JSON object");
  }
  for (const key of Object.keys(body)) {
    if (!ALLOWED_FIELDS.has(key)) throw new BadRequest(`unknown field ${key}`);
  }

  const fields = body as Record<string, unknown>;
  const request = readRenderRequest(body);
  if (typeof fields.preset !== "string") throw new BadRequest("preset must be a known preset id");
  const preset = findPreset(fields.preset);
  if (!preset) throw new BadRequest("unknown preset");
  if (typeof fields.format !== "string" || !(FORMATS as readonly string[]).includes(fields.format)) {
    throw new BadRequest(`format must be one of ${FORMATS.join(", ")}`);
  }
  const format = fields.format as ExportFormat;
  if (!isFormatSupported(preset, format)) throw new BadRequest(`${format} is not supported by the ${preset.id} preset`);

  try {
    return {
      files: request.files,
      entry: request.entry,
      preset,
      format,
      settings: resolvePreset(preset, format, {
        ...(request.theme === undefined ? {} : { theme: request.theme }),
        ...(request.background === undefined ? {} : { background: request.background }),
        ...(request.source === undefined ? {} : { source: request.source }),
        ...(request.fonts === undefined ? {} : { fonts: request.fonts }),
      }),
    };
  } catch (error) {
    if (error instanceof BadRequest) throw error;
    throw new BadRequest(error instanceof Error ? error.message : "invalid export settings");
  }
}

export class ExportPreviewLimitError extends Error {
  readonly status = 413;
}

function qualityTarget(preset: ExportPreset): QualityTarget {
  if (preset.id === "raw") return "raw";
  if (preset.id.startsWith("github")) return "github";
  if (preset.id.startsWith("confluence")) return "confluence";
  if (preset.id.startsWith("notion")) return "notion";
  if (preset.id.startsWith("slides")) return "slides";
  if (preset.id.startsWith("letter")) return "letter";
  if (preset.id.startsWith("a4")) return "a4";
  return "docs";
}

function formatCapability(format: ExportFormat, runtime: ExportPreviewRuntime): ExportPreviewFormatCapability {
  if (runtime === "local") return { runtime, format, scope: "generic-format-rendering", renderable: true };
  if (format === "pdf") {
    return { runtime, format, scope: "generic-format-rendering", renderable: false, httpStatus: 501, reason: "PDF rendering is not available in the cloud runtime." };
  }
  return { runtime, format, scope: "generic-format-rendering", renderable: true };
}

export function presetExportAvailable(preset: ExportPreset, format: ExportFormat, runtime: ExportPreviewRuntime): boolean {
  if (!isFormatSupported(preset, format)) return false;
  if (runtime === "local") return true;
  if (format === "pdf") return false;
  if (format === "png" || format === "jpeg") return preset.cloudRaster;
  return format === "svg";
}

/** Parse, compile and lay out exactly once, returning an internal plan for the runtime renderer. */
export async function prepareExport(body: unknown, runtime: ExportPreviewRuntime): Promise<PreparedExport> {
  const request = readExportPreviewRequest(body);
  const preset = { id: request.preset.id, name: request.preset.name, destination: request.preset.destination };
  const vector = request.format === "svg" || request.format === "pdf";
  const available = presetExportAvailable(request.preset, request.format, runtime);
  const capability = formatCapability(request.format, runtime);
  const base = {
    saved: false as const,
    presetExportImplemented: available,
    preset,
    settings: request.settings,
    formatRuntimeCapability: capability,
    estimateScope: vector ? "vector" as const : "raster" as const,
    estimateNote: available
      ? "Dimensions and warnings use the same destination placement plan as file output; no file is generated by this preview."
      : runtime === "cloud" && request.format === "pdf"
        ? "PDF output is not available in the cloud runtime; use a local export."
        : "This cloud raster export is disabled by the preset cloudRaster policy; no file is generated.",
  };

  const compiled = compile(request.files, request.entry);
  if (!compiled.ok) return { ok: false, response: { ...base, ok: false, compiled: false, diagnostics: compiled.diagnostics } };
  if (compiled.doc.nodes.length + compiled.used.nodes.length > 500) {
    throw new ExportPreviewLimitError("Export source bundle exceeds 500 declared nodes (entry and imported declarations). Split the diagram into smaller views.");
  }
  const scene = await layout(compiled);
  if (scene.items.length > 5000) throw new ExportPreviewLimitError("This diagram is too complex for a bounded export.");
  if (![scene.width, scene.height].every((value) => Number.isFinite(value) && value > 0)) {
    throw new ExportPreviewLimitError("This diagram has dimensions outside the export bounds.");
  }
  let plan: PresetExportPlan;
  try {
    plan = planPresetExport(scene, request.settings, runtime);
  } catch (error) {
    throw new ExportPreviewLimitError(error instanceof Error ? error.message : "This diagram cannot fit within the export bounds.");
  }
  return { ok: true, request, compiled, scene, plan, base };
}

/** Compile and lay out once. This returns estimates only and never renders or persists an export. */
export async function previewExport(body: unknown, runtime: ExportPreviewRuntime): Promise<ExportPreviewResult> {
  const prepared = await prepareExport(body, runtime);
  if (!prepared.ok) return prepared.response;
  const { request, compiled, scene, plan, base } = prepared;
  const vector = request.format === "svg" || request.format === "pdf";
  const contentWidth = plan.contentWidth;
  const contentHeight = plan.contentHeight;
  const quality = qualityReport(scene, compiled.doc.colors, {
    target: qualityTarget(request.preset),
    ...(contentWidth === undefined ? {} : { targetWidth: contentWidth }),
    ...(contentHeight === undefined ? {} : { targetHeight: contentHeight }),
    minFont: request.preset.minTextSize,
    theme: request.settings.theme === "auto" ? "both" : request.settings.theme,
  });

  return {
    ...base,
    ok: true,
    compiled: true,
    diagnostics: compiled.diagnostics,
    dimensions: {
      diagram: { width: scene.width, height: scene.height, unit: "css-px" },
      estimated: { width: plan.outputWidth, height: plan.outputHeight, unit: vector ? "css-px" : "px" },
    },
    placement: {
      unit: "css-px",
      margins: request.settings.margins,
      ...(request.settings.targetWidth === undefined ? {} : { targetWidth: request.settings.targetWidth }),
      ...(request.settings.targetHeight === undefined ? {} : { targetHeight: request.settings.targetHeight }),
      contentWidth,
      contentHeight,
    },
    exportPreview: {
      settings: request.settings,
      scale: plan.scale,
      outputWidth: plan.outputWidth,
      outputHeight: plan.outputHeight,
      ...(request.settings.targetWidth === undefined ? {} : { targetWidth: request.settings.targetWidth }),
      ...(request.settings.targetHeight === undefined ? {} : { targetHeight: request.settings.targetHeight }),
      downscaled: plan.downscaled,
      requestedScale: plan.requestedScale,
      warnings: base.presetExportImplemented ? plan.warnings : [...plan.warnings, base.estimateNote],
    },
    qualityReport: quality,
  };
}
