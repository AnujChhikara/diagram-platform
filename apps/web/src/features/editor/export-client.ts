import type { ExportPreviewBase, ExportPreviewFormatCapability, ExportPreviewResult } from "@dg/api";
import { findPreset, isFormatSupported, resolvePreset, type ExportFormat, type ExportPreset, type ExportSettings } from "@dg/core/presets";
import {
  vectorPdf,
  compileAndLayout,
  encodeSourcePayload,
  paletteOf,
  planPresetExportLocal,
  qualityReportLocal,
  qualityTargetForPreset,
  rasterizeSvgInBrowser,
  renderSvgBrowser,
  validateBundle,
  type Files,
} from "../../shared/api.ts";

export type PresetExportPayload = {
  files: Files;
  entry: string;
  preset: string;
  format: ExportFormat;
  theme: "auto" | "light" | "dark";
  background: boolean;
  source: boolean;
  fonts: boolean;
};

export class ExportClientError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

const MIME_TYPES: Record<ExportFormat, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpeg: "image/jpeg",
  pdf: "application/pdf",
};

const FORMATS: readonly ExportFormat[] = ["svg", "png", "jpeg", "pdf"];

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted", "AbortError");
  }
}

function parsePayload(payload: PresetExportPayload): {
  files: Files;
  entry: string;
  preset: ExportPreset;
  format: ExportFormat;
  settings: ExportSettings;
} {
  let checked: { files: Files; entry: string };
  try {
    checked = validateBundle(payload.files, payload.entry);
  } catch (error) {
    throw new ExportClientError(error instanceof Error ? error.message : "Invalid diagram bundle.", 400);
  }
  const preset = findPreset(payload.preset);
  if (!preset) throw new ExportClientError("Unknown export preset.", 400);
  if (!FORMATS.includes(payload.format)) {
    throw new ExportClientError(`Format must be one of ${FORMATS.join(", ")}.`, 400);
  }
  if (!isFormatSupported(preset, payload.format)) {
    throw new ExportClientError(`${payload.format.toUpperCase()} is not supported by the ${preset.name} preset.`, 400);
  }
  try {
    const settings = resolvePreset(preset, payload.format, {
      theme: payload.theme,
      background: payload.background,
      source: payload.source,
      fonts: payload.fonts,
    });
    return { files: checked.files, entry: checked.entry, preset, format: payload.format, settings };
  } catch (error) {
    throw new ExportClientError(error instanceof Error ? error.message : "Invalid export settings.", 400);
  }
}

function localCapability(format: ExportFormat): ExportPreviewFormatCapability {
  return {
    runtime: "local",
    format,
    scope: "generic-format-rendering",
    renderable: true,
  };
}

function localBase(preset: ExportPreset, format: ExportFormat, settings: ExportSettings): ExportPreviewBase {
  const vector = format === "svg" || format === "pdf";
  const capability = localCapability(format);
  return {
    saved: false,
    presetExportImplemented: capability.renderable,
    preset: { id: preset.id, name: preset.name, destination: preset.destination },
    settings,
    formatRuntimeCapability: capability,
    estimateScope: vector ? "vector" : "raster",
    estimateNote: "Rendered locally in your browser.",
  };
}

function sanitizeFilename(fallback: string, format: ExportFormat): string {
  const leaf = fallback.split(/[\\/]/).at(-1)?.replace(/[\u0000-\u001f\u007f]/g, "").trim() ?? "";
  let candidate = leaf && leaf !== "." && leaf !== ".." ? leaf : "diagram";
  candidate = candidate.replace(/[^\p{L}\p{N}._-]/gu, "_").replace(/^\.+/, "") || "diagram";
  const extension = `.${format === "jpeg" ? "jpg" : format}`;
  const currentExtension = /\.[A-Za-z0-9]+$/.exec(candidate)?.[0].toLowerCase();
  if (currentExtension !== extension) {
    candidate = `${candidate.replace(/\.[A-Za-z0-9]+$/, "")}${extension}`;
  }
  return candidate;
}

/** Compute the local browser export estimate for this exact source bundle and settings. */
export async function requestExportPreview(payload: PresetExportPayload, signal?: AbortSignal): Promise<ExportPreviewResult> {
  throwIfAborted(signal);
  const request = parsePayload(payload);
  const base = localBase(request.preset, request.format, request.settings);
  const { compiled, scene } = await compileAndLayout(request.files, request.entry, signal);
  if (!compiled.ok || !scene) {
    return { ...base, ok: false, compiled: false, diagnostics: compiled.diagnostics };
  }
  if (compiled.doc.nodes.length + compiled.used.nodes.length > 500) {
    throw new ExportClientError("Export source bundle exceeds 500 declared nodes. Split the diagram into smaller views.", 413);
  }
  if (scene.items.length > 5000) {
    throw new ExportClientError("This diagram is too complex for a bounded export.", 413);
  }
  let plan;
  try {
    plan = await planPresetExportLocal(scene, request.settings);
  } catch (error) {
    throw new ExportClientError(error instanceof Error ? error.message : "This diagram cannot fit within the export bounds.", 413);
  }
  throwIfAborted(signal);
  const vector = request.format === "svg" || request.format === "pdf";
  const quality = await qualityReportLocal(scene, compiled.doc.colors, {
    target: qualityTargetForPreset(request.preset),
    targetWidth: plan.contentWidth,
    targetHeight: plan.contentHeight,
    minFont: request.preset.minTextSize,
    theme: request.settings.theme === "auto" ? "both" : request.settings.theme,
  });
  throwIfAborted(signal);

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
      contentWidth: plan.contentWidth,
      contentHeight: plan.contentHeight,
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

export type ExportFileResponse = { blob: Blob; filename: string; contentType: string };

/** Render and return a real preset export entirely in the browser. */
export async function requestExportFile(
  payload: PresetExportPayload,
  fallbackFilename: string,
  signal?: AbortSignal,
): Promise<ExportFileResponse> {
  throwIfAborted(signal);
  const request = parsePayload(payload);
  const { compiled, scene } = await compileAndLayout(request.files, request.entry, signal);
  if (!compiled.ok || !scene) {
    throw new ExportClientError("Fix the errors in the diagram before exporting.", 422);
  }
  let plan;
  try {
    plan = await planPresetExportLocal(scene, request.settings);
  } catch (error) {
    throw new ExportClientError(error instanceof Error ? error.message : "This diagram cannot fit within the export bounds.", 413);
  }
  throwIfAborted(signal);

  const metadata = request.settings.source && request.format !== "jpeg" ? encodeSourcePayload(compiled) : undefined;
  const svg = await renderSvgBrowser(
    scene,
    {
      theme: request.settings.theme,
      background: request.format === "jpeg" ? true : request.settings.background,
      embedFonts: request.format === "svg" && request.settings.fonts,
      palette: paletteOf(compiled.doc.colors),
      ...(request.format === "svg" && metadata !== undefined ? { metadata } : {}),
      width: plan.canvasWidth,
      height: plan.canvasHeight,
      transform: `translate(${plan.offsetX} ${plan.offsetY}) scale(${plan.contentScale})`,
    },
    signal,
  );
  throwIfAborted(signal);

  const expected = MIME_TYPES[request.format];
  let blob: Blob;
  if (request.format === "svg") {
    blob = new Blob([svg], { type: expected });
  } else if (request.format === "pdf") {
    blob = await vectorPdf(svg, plan.canvasWidth, plan.canvasHeight, signal);
  } else {
    blob = await rasterizeSvgInBrowser(
      svg,
      {
        format: request.format,
        width: plan.outputWidth,
        height: plan.outputHeight,
        backgroundFill: request.settings.theme === "dark" ? "#0d1117" : "#ffffff",
        ...(request.format === "png" && metadata !== undefined ? { embedSource: metadata } : {}),
      },
      signal,
    );
  }
  throwIfAborted(signal);
  if (blob.size === 0) throw new ExportClientError("The browser produced an empty export.");
  return {
    blob,
    contentType: expected,
    filename: sanitizeFilename(fallbackFilename, request.format),
  };
}
