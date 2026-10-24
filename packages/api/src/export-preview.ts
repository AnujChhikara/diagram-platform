import {
  compile,
  findPreset,
  isFormatSupported,
  layout,
  qualityPreview,
  qualityReport,
  resolvePreset,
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
  presetExportImplemented: false;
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
        estimated: { width: number; height: number; unit: "px" | "nominal-raster-proxy-px" };
      };
      placement: {
        unit: "css-px";
        margins: ExportSettings["margins"];
        targetWidth?: number;
        targetHeight?: number;
        contentWidth?: number;
        contentHeight?: number;
      };
      exportPreview: ReturnType<typeof qualityPreview>;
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

/** Compile and lay out once. This returns estimates only and never renders or persists an export. */
export async function previewExport(body: unknown, runtime: ExportPreviewRuntime): Promise<ExportPreviewResult> {
  const request = readExportPreviewRequest(body);
  const preset = { id: request.preset.id, name: request.preset.name, destination: request.preset.destination };
  const vector = request.format === "svg" || request.format === "pdf";
  const base = {
    saved: false as const,
    presetExportImplemented: false as const,
    preset,
    settings: request.settings,
    formatRuntimeCapability: formatCapability(request.format, runtime),
    estimateScope: vector ? "vector" as const : "raster" as const,
    estimateNote: vector
      ? "Vector placement estimate only; no file is generated and these dimensions are not verified output bytes. Preset-aware export is not implemented; capability describes generic format rendering only."
      : "Preset raster estimate only; cloudRaster presets use the existing cloud raster budget estimate. No file is generated. Preset-aware export is not implemented; capability describes generic format rendering only.",
  };

  const compiled = compile(request.files, request.entry);
  if (!compiled.ok) return { ...base, ok: false, compiled: false, diagnostics: compiled.diagnostics };
  if (compiled.doc.nodes.length + compiled.used.nodes.length > 500) {
    throw new ExportPreviewLimitError("Export preview source bundle exceeds 500 declared nodes (entry and imported declarations). Split the diagram into smaller views.");
  }

  const scene = await layout(compiled);
  if (scene.items.length > 5000) {
    throw new ExportPreviewLimitError("This diagram is too complex for a bounded export preview.");
  }
  if (![scene.width, scene.height].every((value) => Number.isFinite(value) && value > 0)) {
    throw new ExportPreviewLimitError("This diagram has dimensions outside the preview bounds.");
  }

  const exportPreview = qualityPreview(scene, request.settings);
  const contentWidth = request.settings.targetWidth === undefined
    ? undefined
    : Math.max(1, request.settings.targetWidth - request.settings.margins.left - request.settings.margins.right);
  const contentHeight = request.settings.targetHeight === undefined
    ? undefined
    : Math.max(1, request.settings.targetHeight - request.settings.margins.top - request.settings.margins.bottom);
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
      estimated: {
        width: exportPreview.outputWidth,
        height: exportPreview.outputHeight,
        unit: vector ? "nominal-raster-proxy-px" : "px",
      },
    },
    placement: {
      unit: "css-px",
      margins: request.settings.margins,
      ...(request.settings.targetWidth === undefined ? {} : { targetWidth: request.settings.targetWidth }),
      ...(request.settings.targetHeight === undefined ? {} : { targetHeight: request.settings.targetHeight }),
      ...(contentWidth === undefined ? {} : { contentWidth }),
      ...(contentHeight === undefined ? {} : { contentHeight }),
    },
    exportPreview,
    qualityReport: quality,
  };
}
