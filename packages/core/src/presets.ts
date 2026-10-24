import type { Scene } from "@dg/layout";
import type { Theme } from "@dg/render";
import { smallestTextPoints, type PlacementBox } from "./text-metrics.ts";

export type ExportFormat = "svg" | "png" | "jpeg" | "pdf";

export type PresetMargins = { top: number; right: number; bottom: number; left: number };

/** A destination-aware export preset. All values are deterministic and serialisable. */
export type ExportPreset = {
  id: string;
  name: string;
  destination: string;
  description: string;
  /** Target placement width in CSS px. Undefined means "use the diagram's natural width". */
  width?: number;
  /** Target placement height in CSS px. Undefined means "unconstrained". */
  height?: number;
  margins: PresetMargins;
  /** Default raster scale. `"fit"` scales the output to the target dimensions. */
  defaultScale: number | "fit";
  /** When fitting, the maximum pixel density to use when the diagram is smaller than the target. */
  density: number;
  minScale: number;
  maxScale: number;
  defaultTheme: Theme;
  /** Whether the output has an opaque background by default. */
  defaultBackground: boolean;
  /** Whether transparent background is supported for this preset (SVG/PNG only). */
  supportsTransparency: boolean;
  formats: readonly ExportFormat[];
  /** Minimum readable text size, in pt, at the target placement width. */
  minTextSize: number;
  /** Whether the cloud rasteriser can produce this preset. */
  cloudRaster: boolean;
  /** Local pixel budget applied when fitting (e.g. Google Docs' 25 MP cap). */
  maxPixels?: number;
};

export type PresetOverrides = {
  margins?: Partial<PresetMargins> | undefined;
  scale?: number | "fit" | undefined;
  theme?: Theme | undefined;
  background?: boolean | undefined;
  textSize?: number | undefined;
};

export type ExportSettings = {
  preset: ExportPreset;
  format: ExportFormat;
  theme: Theme;
  background: boolean;
  margins: PresetMargins;
  scale: number | "fit";
  targetWidth?: number;
  targetHeight?: number;
  source: boolean;
  fonts: boolean;
};

export type ExportQualityPreview = {
  settings: ExportSettings;
  /** Raster scale estimate; vector formats carry only a nominal estimate. */
  scale: number;
  outputWidth: number;
  outputHeight: number;
  targetWidth?: number;
  targetHeight?: number;
  /** True when the cloud raster budget forced the scale down. */
  downscaled: boolean;
  /** Scale requested before any budget cap. */
  requestedScale: number;
  warnings: string[];
};

export const CLOUD_MAX_RASTER_PIXELS = 4_000_000;
export const CLOUD_MAX_RASTER_SIDE = 8192;

const ZERO_MARGINS: PresetMargins = { top: 0, right: 0, bottom: 0, left: 0 };
const PRINT_MARGINS: PresetMargins = { top: 72, right: 72, bottom: 72, left: 72 };

export const PRESETS: readonly ExportPreset[] = [
  {
    id: "raw",
    name: "Raw diagram",
    destination: "file",
    description: "The diagram at its natural size. Default for the legacy dg render/export path.",
    margins: ZERO_MARGINS,
    defaultScale: 2,
    density: 2,
    minScale: 0.5,
    maxScale: 6,
    defaultTheme: "auto",
    defaultBackground: true,
    supportsTransparency: true,
    formats: ["svg", "png", "jpeg", "pdf"],
    minTextSize: 7,
    cloudRaster: true,
  },
  {
    id: "a4-portrait",
    name: "A4 portrait",
    destination: "print",
    description: "ISO A4 page (794×1123 CSS px) with 72 px margins.",
    width: 794,
    height: 1123,
    margins: PRINT_MARGINS,
    defaultScale: "fit",
    density: 1,
    minScale: 0.25,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: true,
    supportsTransparency: false,
    formats: ["pdf", "svg", "png"],
    minTextSize: 10,
    cloudRaster: false,
  },
  {
    id: "a4-landscape",
    name: "A4 landscape",
    destination: "print",
    description: "ISO A4 landscape page (1123×794 CSS px) with 72 px margins.",
    width: 1123,
    height: 794,
    margins: PRINT_MARGINS,
    defaultScale: "fit",
    density: 1,
    minScale: 0.25,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: true,
    supportsTransparency: false,
    formats: ["pdf", "svg", "png"],
    minTextSize: 10,
    cloudRaster: false,
  },
  {
    id: "letter-portrait",
    name: "US Letter portrait",
    destination: "print",
    description: "US Letter page (816×1056 CSS px) with 72 px margins.",
    width: 816,
    height: 1056,
    margins: PRINT_MARGINS,
    defaultScale: "fit",
    density: 1,
    minScale: 0.25,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: true,
    supportsTransparency: false,
    formats: ["pdf", "svg", "png"],
    minTextSize: 10,
    cloudRaster: false,
  },
  {
    id: "letter-landscape",
    name: "US Letter landscape",
    destination: "print",
    description: "US Letter landscape page (1056×816 CSS px) with 72 px margins.",
    width: 1056,
    height: 816,
    margins: PRINT_MARGINS,
    defaultScale: "fit",
    density: 1,
    minScale: 0.25,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: true,
    supportsTransparency: false,
    formats: ["pdf", "svg", "png"],
    minTextSize: 10,
    cloudRaster: false,
  },
  {
    id: "google-docs",
    name: "Google Docs page width",
    destination: "Google Docs",
    description: "PNG sized for the Google Docs page content width (624 CSS px at 3× density).",
    width: 624,
    margins: ZERO_MARGINS,
    defaultScale: "fit",
    density: 3,
    minScale: 0.5,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: true,
    supportsTransparency: false,
    formats: ["png"],
    minTextSize: 7,
    cloudRaster: true,
    maxPixels: 25_000_000,
  },
  {
    id: "slides-16-9",
    name: "Slides / PowerPoint 16:9",
    destination: "slides",
    description: "1920×1080 CSS px slide, 16:9, with optional transparency.",
    width: 1920,
    height: 1080,
    margins: ZERO_MARGINS,
    defaultScale: "fit",
    density: 2,
    minScale: 0.25,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: true,
    supportsTransparency: true,
    formats: ["png", "svg"],
    minTextSize: 10,
    cloudRaster: true,
  },
  {
    id: "confluence-narrow",
    name: "Confluence narrow column",
    destination: "Confluence",
    description: "760 CSS px wide, suitable for a narrow Confluence column.",
    width: 760,
    margins: ZERO_MARGINS,
    defaultScale: "fit",
    density: 2,
    minScale: 0.5,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: true,
    supportsTransparency: true,
    formats: ["png", "svg"],
    minTextSize: 8,
    cloudRaster: true,
  },
  {
    id: "confluence-full",
    name: "Confluence full width",
    destination: "Confluence",
    description: "1200 CSS px wide, suitable for full-width Confluence pages.",
    width: 1200,
    margins: ZERO_MARGINS,
    defaultScale: "fit",
    density: 2,
    minScale: 0.5,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: true,
    supportsTransparency: true,
    formats: ["png", "svg"],
    minTextSize: 8,
    cloudRaster: true,
  },
  {
    id: "notion-narrow",
    name: "Notion narrow",
    destination: "Notion",
    description: "730 CSS px wide, suitable for Notion's narrow page view.",
    width: 730,
    margins: ZERO_MARGINS,
    defaultScale: "fit",
    density: 2,
    minScale: 0.5,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: true,
    supportsTransparency: true,
    formats: ["png", "svg"],
    minTextSize: 8,
    cloudRaster: true,
  },
  {
    id: "notion-full",
    name: "Notion full width",
    destination: "Notion",
    description: "1140 CSS px wide, suitable for Notion's full-width page view.",
    width: 1140,
    margins: ZERO_MARGINS,
    defaultScale: "fit",
    density: 2,
    minScale: 0.5,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: true,
    supportsTransparency: true,
    formats: ["png", "svg"],
    minTextSize: 8,
    cloudRaster: true,
  },
  {
    id: "github-readme-light",
    name: "GitHub README light",
    destination: "GitHub",
    description: "888 CSS px wide SVG/PNG with a light theme and transparent background.",
    width: 888,
    margins: ZERO_MARGINS,
    defaultScale: "fit",
    density: 2,
    minScale: 0.5,
    maxScale: 6,
    defaultTheme: "light",
    defaultBackground: false,
    supportsTransparency: true,
    formats: ["svg", "png"],
    minTextSize: 8,
    cloudRaster: true,
  },
  {
    id: "github-readme-dark",
    name: "GitHub README dark",
    destination: "GitHub",
    description: "888 CSS px wide SVG/PNG with a dark theme and transparent background.",
    width: 888,
    margins: ZERO_MARGINS,
    defaultScale: "fit",
    density: 2,
    minScale: 0.5,
    maxScale: 6,
    defaultTheme: "dark",
    defaultBackground: false,
    supportsTransparency: true,
    formats: ["svg", "png"],
    minTextSize: 8,
    cloudRaster: true,
  },
];

const PRESET_INDEX = new Map(PRESETS.map((preset) => [preset.id, preset]));

export function listPresets(): readonly ExportPreset[] {
  return PRESETS;
}

export function findPreset(id: string): ExportPreset | undefined {
  return PRESET_INDEX.get(id);
}

export function isFormatSupported(preset: ExportPreset, format: ExportFormat): boolean {
  return preset.formats.includes(format);
}

function resolvedTheme(preset: ExportPreset, format: ExportFormat, theme?: Theme): Exclude<Theme, "auto"> | "auto" {
  const chosen = theme ?? preset.defaultTheme;
  if (chosen === "auto" && (format === "png" || format === "jpeg" || format === "pdf")) return "light";
  return chosen;
}

export function resolvePreset(
  preset: ExportPreset,
  format: ExportFormat,
  overrides: PresetOverrides & { source?: boolean; fonts?: boolean } = {},
): ExportSettings {
  const background = overrides.background ?? preset.defaultBackground;
  if (!background && !preset.supportsTransparency) {
    throw new Error(`the ${preset.name} preset does not support transparent output`);
  }
  return {
    preset,
    format,
    theme: resolvedTheme(preset, format, overrides.theme),
    background,
    margins: { ...preset.margins, ...overrides.margins },
    scale: overrides.scale ?? preset.defaultScale,
    ...(preset.width === undefined ? {} : { targetWidth: preset.width }),
    ...(preset.height === undefined ? {} : { targetHeight: preset.height }),
    source: overrides.source ?? true,
    fonts: overrides.fonts ?? true,
  };
}

/** Clamp a scale to the cloud raster budget. */
export function rasterBudgetScale(
  width: number,
  height: number,
  scale: number,
  maxPixels: number = CLOUD_MAX_RASTER_PIXELS,
  maxSide: number = CLOUD_MAX_RASTER_SIDE,
): number {
  if (![width, height, scale].every((value) => Number.isFinite(value) && value > 0)) return scale;
  const outputW = width * scale;
  const outputH = height * scale;
  if (outputW <= maxSide && outputH <= maxSide && outputW * outputH <= maxPixels) return scale;
  return Math.min(scale, maxSide / width, maxSide / height, Math.sqrt(maxPixels / (width * height)));
}

/** Return the numeric scale that will actually be used for a raster export. */
export function effectiveScale(scene: Scene, settings: ExportSettings): number {
  const { preset } = settings;
  let base: number;
  if (typeof settings.scale === "number") {
    base = settings.scale;
  } else {
    base = preset.density;
    const targetW = (preset.width ?? scene.width) - settings.margins.left - settings.margins.right;
    const targetH = preset.height ? preset.height - settings.margins.top - settings.margins.bottom : Infinity;
    const fitW = (targetW * preset.density) / scene.width;
    const fitH = preset.height ? (targetH * preset.density) / scene.height : Infinity;
    base = Math.min(preset.density, fitW, fitH);
  }
  if (preset.maxPixels !== undefined) {
    base = Math.min(base, Math.sqrt(preset.maxPixels / (scene.width * scene.height)));
  }
  return Math.max(preset.minScale, Math.min(base, preset.maxScale));
}

/** The area content is placed into: the page size less margins. */
function contentBox(settings: ExportSettings): PlacementBox {
  const { margins } = settings;
  return {
    ...(settings.targetWidth === undefined ? {} : { width: settings.targetWidth - margins.left - margins.right }),
    ...(settings.targetHeight === undefined ? {} : { height: settings.targetHeight - margins.top - margins.bottom }),
  };
}

/** Build a quality preview for the resolved export settings. */
export function qualityPreview(scene: Scene, settings: ExportSettings): ExportQualityPreview {
  const requestedScale = effectiveScale(scene, settings);
  const isRaster = settings.format === "png" || settings.format === "jpeg";
  const scale = isRaster && settings.preset.cloudRaster
    ? rasterBudgetScale(scene.width, scene.height, requestedScale)
    : requestedScale;
  const outputWidth = Math.ceil(scene.width * scale);
  const outputHeight = Math.ceil(scene.height * scale);
  const downscaled = scale < requestedScale;

  const warnings: string[] = [];
  if (downscaled) {
    warnings.push(
      `cloud raster limit (${CLOUD_MAX_RASTER_PIXELS.toLocaleString()} pixels and ${CLOUD_MAX_RASTER_SIDE}px per side) forces scale from ${requestedScale.toFixed(2)} to ${scale.toFixed(2)} (${outputWidth}×${outputHeight}px)`,
    );
  }

  const box = contentBox(settings);
  const smallestAtTarget = smallestTextPoints(scene, box);
  if (smallestAtTarget !== undefined && smallestAtTarget < settings.preset.minTextSize) {
    warnings.push(
      `smallest text is ${smallestAtTarget} pt at ${settings.preset.name} content width (aim for ${settings.preset.minTextSize} pt or more)`,
    );
  }

  const aspect = Math.max(scene.width, scene.height) / Math.max(1, Math.min(scene.width, scene.height));
  if (aspect > 5) {
    warnings.push(`diagram is ${aspect.toFixed(1)}:1, a thin strip on a page; consider splitting it`);
  }

  if (box.width !== undefined && scene.width > box.width) {
    warnings.push(`diagram width (${scene.width}px) exceeds ${settings.preset.name} content width (${box.width}px)`);
  }

  return {
    settings,
    scale,
    outputWidth,
    outputHeight,
    ...(settings.targetWidth === undefined ? {} : { targetWidth: settings.targetWidth }),
    ...(settings.targetHeight === undefined ? {} : { targetHeight: settings.targetHeight }),
    downscaled,
    requestedScale,
    warnings,
  };
}
