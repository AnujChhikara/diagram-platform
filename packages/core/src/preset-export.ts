import type { Scene } from "@dg/layout";
import { smallestTextPoints } from "./text-metrics.ts";
import { toSvg } from "./draw.ts";
import type { PaletteOverride } from "@dg/render";
import {
  CLOUD_MAX_RASTER_PIXELS,
  CLOUD_MAX_RASTER_SIDE,
  type ExportSettings,
} from "./presets.ts";

export const LOCAL_EXPORT_MAX_PIXELS = 25_000_000;
export const LOCAL_EXPORT_MAX_SIDE = 8192;
export const PRESET_SVG_MAX_BYTES = 8 * 1024 * 1024;

export class PresetExportLimitError extends Error {
  readonly status = 413;
}

export type PresetExportBudget = "local" | "cloud";

export type PresetExportPlan = {
  canvasWidth: number;
  canvasHeight: number;
  contentWidth: number;
  contentHeight: number;
  contentScale: number;
  offsetX: number;
  offsetY: number;
  /** Raster density applied to the complete canvas; vector files use 1. */
  scale: number;
  requestedScale: number;
  outputWidth: number;
  outputHeight: number;
  downscaled: boolean;
  warnings: string[];
};

function finitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function fits(width: number, height: number, scale: number, maxPixels: number, maxSide: number): boolean {
  const pixelWidth = Math.ceil(width * scale);
  const pixelHeight = Math.ceil(height * scale);
  return pixelWidth > 0 && pixelHeight > 0 && pixelWidth <= maxSide && pixelHeight <= maxSide && pixelWidth * pixelHeight <= maxPixels;
}

function boundedRasterScale(width: number, height: number, requested: number, maxPixels: number, maxSide: number): number {
  if (![width, height, requested, maxPixels, maxSide].every(finitePositive)) throw new Error("export dimensions are outside the supported range");
  if (fits(width, height, requested, maxPixels, maxSide)) return requested;

  // Find the largest representable density whose ceil-rounded whole-canvas size is safe.
  let low = Math.max(1 / width, 1 / height);
  let high = requested;
  if (!fits(width, height, low, maxPixels, maxSide)) throw new Error("the export canvas cannot fit within the raster safety limit");
  for (let index = 0; index < 64; index += 1) {
    const middle = (low + high) / 2;
    if (fits(width, height, middle, maxPixels, maxSide)) low = middle;
    else high = middle;
  }
  // Keep a little room below the floating-point boundary before the renderer's ceil rounding.
  let scale = low * (1 - Number.EPSILON * 8);
  while (!fits(width, height, scale, maxPixels, maxSide)) scale *= 1 - 1e-12;
  if (!finitePositive(scale)) throw new Error("the export canvas cannot fit within the raster safety limit");
  return scale;
}

/**
 * Deterministic placement for preview and real exports. Content is never enlarged;
 * page whitespace and margins are part of the canvas itself.
 */
export function planPresetExport(
  scene: Scene,
  settings: ExportSettings,
  budget: PresetExportBudget = "local",
): PresetExportPlan {
  if (![scene.width, scene.height].every(finitePositive)) throw new Error("diagram dimensions are outside the supported range");
  const { margins, preset, format } = settings;
  if (!Object.values(margins).every((value) => Number.isFinite(value) && value >= 0)) throw new Error("export margins must be finite and non-negative");

  const raw = preset.id === "raw";
  const pageWidth = raw ? scene.width : (settings.targetWidth ?? scene.width + margins.left + margins.right);
  const availableWidth = raw ? scene.width : pageWidth - margins.left - margins.right;
  const availableHeight = settings.targetHeight === undefined
    ? Number.POSITIVE_INFINITY
    : settings.targetHeight - margins.top - margins.bottom;
  if (![pageWidth, availableWidth].every(finitePositive) || (Number.isFinite(availableHeight) && !finitePositive(availableHeight))) {
    throw new Error("export margins leave no usable content area");
  }

  const contentScale = raw ? 1 : Math.min(1, availableWidth / scene.width, availableHeight / scene.height);
  const contentWidth = scene.width * contentScale;
  const contentHeight = scene.height * contentScale;
  const canvasWidth = Math.round((raw ? scene.width : pageWidth) * 100) / 100;
  const canvasHeight = Math.round((raw
    ? scene.height
    : settings.targetHeight ?? (margins.top + contentHeight + margins.bottom)) * 100) / 100;
  const offsetX = raw ? 0 : margins.left + (availableWidth - contentWidth) / 2;
  const offsetY = raw ? 0 : margins.top + (Number.isFinite(availableHeight) ? (availableHeight - contentHeight) / 2 : 0);
  if (![canvasWidth, canvasHeight, contentWidth, contentHeight, contentScale, offsetX, offsetY].every(Number.isFinite) || !finitePositive(canvasWidth) || !finitePositive(canvasHeight) || !finitePositive(contentWidth) || !finitePositive(contentHeight)) {
    throw new Error("export dimensions are outside the supported range");
  }

  const raster = format === "png" || format === "jpeg";
  const requestedScale = raster ? preset.density : 1;
  const maxPixels = Math.min(budget === "cloud" ? CLOUD_MAX_RASTER_PIXELS : LOCAL_EXPORT_MAX_PIXELS, preset.maxPixels ?? Number.POSITIVE_INFINITY);
  const maxSide = budget === "cloud" ? CLOUD_MAX_RASTER_SIDE : LOCAL_EXPORT_MAX_SIDE;
  const scale = raster ? boundedRasterScale(canvasWidth, canvasHeight, requestedScale, maxPixels, maxSide) : 1;
  const outputWidth = raster ? Math.ceil(canvasWidth * scale) : canvasWidth;
  const outputHeight = raster ? Math.ceil(canvasHeight * scale) : canvasHeight;
  const downscaled = raster && scale < requestedScale;
  const warnings: string[] = [];
  if (downscaled) {
    const label = budget === "cloud" ? "cloud raster limit" : "local raster safety limit";
    warnings.push(`${label} (${maxPixels} pixels and ${maxSide}px per side) reduces canvas density from ${requestedScale.toFixed(2)} to ${scale.toFixed(4)} (${outputWidth}×${outputHeight}px)`);
  }

  const smallest = smallestTextPoints(scene, { width: availableWidth, ...(Number.isFinite(availableHeight) ? { height: availableHeight } : {}) });
  if (smallest !== undefined && smallest < preset.minTextSize) {
    warnings.push(`smallest text is ${smallest} pt at ${preset.name} placement (aim for ${preset.minTextSize} pt or more)`);
  }
  const aspect = Math.max(canvasWidth, canvasHeight) / Math.min(canvasWidth, canvasHeight);
  if (aspect > 5) warnings.push(`export canvas is ${aspect.toFixed(1)}:1, a thin strip; consider splitting it`);
  if (format === "jpeg" && settings.source) warnings.push("JPEG cannot preserve editable dg source; no source is embedded");
  if (format === "jpeg" && !settings.background) warnings.push("JPEG cannot preserve transparency; the raster output is opaque");
  if (format !== "svg") warnings.push(`the fonts option is not applicable to ${format.toUpperCase()}; raster and PDF output use the runtime's bundled fonts`);
  warnings.push("Placement is deterministic; no legibility or host-insertion guarantee is implied");

  return {
    canvasWidth,
    canvasHeight,
    contentWidth: availableWidth,
    contentHeight: Number.isFinite(availableHeight) ? availableHeight : contentHeight,
    contentScale,
    offsetX,
    offsetY,
    scale,
    requestedScale,
    outputWidth,
    outputHeight,
    downscaled,
    warnings,
  };
}

/** Render the exact SVG canvas described by the placement plan. */
export function presetPlanSvg(
  scene: Scene,
  settings: ExportSettings,
  plan: PresetExportPlan,
  metadata?: string,
  palette?: PaletteOverride,
): string {
  const options = {
    width: plan.canvasWidth,
    height: plan.canvasHeight,
    background: settings.format === "jpeg" ? true : settings.background,
    embedFonts: settings.format === "svg" && settings.fonts,
    palette,
    ...(metadata === undefined ? {} : { metadata }),
    transform: `translate(${plan.offsetX} ${plan.offsetY}) scale(${plan.contentScale})`,
  };
  return toSvg(scene, settings.theme, options);
}
