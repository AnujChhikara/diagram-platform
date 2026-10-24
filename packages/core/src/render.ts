import { SourceError, svgToJpeg, svgToPdf, svgToPng, type PdfText } from "@dg/export";
import { EMBEDDED_FILE_MAX_BYTES } from "@dg/export/source-limits";
import type { Scene } from "@dg/layout";
import { classColours, num, textClass, type PaletteOverride, type Theme } from "@dg/render";
import { paletteOf, sourcePayload, toSvg } from "./draw.ts";
import type { Compiled } from "./workspace.ts";
import type { ExportSettings, PresetMargins } from "./presets.ts";
import { PRESET_SVG_MAX_BYTES, PresetExportLimitError, presetPlanSvg, type PresetExportPlan } from "./preset-export.ts";

export { DOCS_MAX_PIXELS, DOCS_PAGE_WIDTH_PX, DOCS_PIXEL_RATIO, canTurn, docsScale, layout, sourcePayload, toSvg, type SvgOutput } from "./draw.ts";

export type PdfPageOptions = {
  pageWidth?: number | undefined;
  pageHeight?: number | undefined;
  margins?: PresetMargins | undefined;
  /** Explicit diagram scale. If omitted, the diagram is scaled to fit the printable area. */
  scale?: number | undefined;
  background?: boolean | undefined;
  offsetX?: number | undefined;
  offsetY?: number | undefined;
  /** Keep exact plan transforms for new preset outputs; legacy PDF defaults retain existing rounding. */
  preciseTransform?: boolean | undefined;
};

export function toPng(
  scene: Scene,
  theme: Exclude<Theme, "auto">,
  scale: number,
  source?: string,
  palette?: PaletteOverride | undefined,
  background: boolean = true,
): Buffer {
  return svgToPng(toSvg(scene, theme, { palette, background }), source === undefined ? { scale } : { scale, source });
}

export function toJpeg(scene: Scene, theme: Exclude<Theme, "auto">, scale: number, palette?: PaletteOverride | undefined, background: boolean = true): Buffer {
  return svgToJpeg(toSvg(scene, theme, { palette, background }), { scale });
}

export function toPdf(
  scene: Scene,
  theme: Exclude<Theme, "auto">,
  sources?: Record<string, string>,
  palette?: PaletteOverride | undefined,
  pageOptions?: PdfPageOptions,
): Promise<Buffer> {
  const pageWidth = pageOptions?.pageWidth ?? scene.width;
  const pageHeight = pageOptions?.pageHeight ?? scene.height;
  const margins = pageOptions?.margins ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const printableW = Math.max(1, pageWidth - margins.left - margins.right);
  const printableH = Math.max(1, pageHeight - margins.top - margins.bottom);
  const fitScale = Math.min(1, printableW / scene.width, printableH / scene.height);
  const scale = pageOptions?.scale ?? fitScale;
  const background = pageOptions?.background ?? true;
  const offsetX = pageOptions?.offsetX ?? margins.left;
  const offsetY = pageOptions?.offsetY ?? margins.top;
  const transform = pageOptions?.preciseTransform
    ? `translate(${offsetX} ${offsetY}) scale(${scale})`
    : `translate(${num(offsetX)} ${num(offsetY)}) scale(${num(scale)})`;

  const svgOptions = { palette, background, width: pageWidth, height: pageHeight, transform };
  const fullSvg = toSvg(scene, theme, svgOptions);
  const colours = classColours(fullSvg);
  const halo = colours.get("halo")?.stroke;
  const texts: PdfText[] = scene.items.flatMap((item) => {
    if (item.kind !== "text") return [];
    const classes = textClass(item).split(" ");
    const fill = classes.map((name) => colours.get(name)?.fill).filter((value) => value !== undefined).at(-1) ?? "#000000";
    const text: PdfText = {
      x: item.x * scale + offsetX,
      y: item.y * scale + offsetY,
      lines: item.lines,
      size: item.size * scale,
      semibold: item.weight === "semibold",
      anchor: item.anchor,
      fill,
    };
    if (item.halo && halo) text.halo = halo;
    return [text];
  });
  const shapes = toSvg({ ...scene, items: scene.items.filter((item) => item.kind !== "text") }, theme, svgOptions);
  const options = { width: pageWidth, height: pageHeight, texts, ...(scene.title === undefined ? {} : { title: scene.title }), ...(sources === undefined ? {} : { attachments: sources }) };
  return svgToPdf(shapes, options);
}

export type PresetFile = { bytes: Buffer; contentType: string; extension: "svg" | "png" | "jpg" | "pdf"; warnings: string[] };

/** Create local preset bytes from the same SVG canvas and transform reported in the preview. */
export async function renderPresetFile(
  compiled: Compiled,
  scene: Scene,
  settings: ExportSettings,
  plan: PresetExportPlan,
): Promise<PresetFile> {
  try {
    let embedded: string | undefined;
    if (settings.source && settings.format !== "jpeg") embedded = sourcePayload(compiled);
    const svg = presetPlanSvg(scene, settings, plan, settings.format === "svg" ? embedded : undefined, paletteOf(compiled.doc.colors));
    if (Buffer.byteLength(svg, "utf8") > PRESET_SVG_MAX_BYTES) throw new PresetExportLimitError("the preset SVG exceeds the 8 MiB export limit; export without embedded fonts or source");

    if (settings.format === "svg") return { bytes: Buffer.from(svg), contentType: "image/svg+xml; charset=utf-8", extension: "svg", warnings: plan.warnings };
    if (settings.format === "png") {
      const bytes = svgToPng(svg, { scale: plan.scale, ...(embedded === undefined ? {} : { source: embedded }) });
      if (bytes.byteLength > EMBEDDED_FILE_MAX_BYTES) throw new PresetExportLimitError("the preset raster file exceeds the 32 MiB export limit; reduce its canvas density");
      return { bytes, contentType: "image/png", extension: "png", warnings: plan.warnings };
    }
    if (settings.format === "jpeg") {
      const bytes = svgToJpeg(svg, { scale: plan.scale });
      if (bytes.byteLength > EMBEDDED_FILE_MAX_BYTES) throw new PresetExportLimitError("the preset raster file exceeds the 32 MiB export limit; reduce its canvas density");
      return { bytes, contentType: "image/jpeg", extension: "jpg", warnings: plan.warnings };
    }
    const bytes = await toPdf(scene, settings.theme === "dark" ? "dark" : "light", settings.source ? compiled.sources : undefined, paletteOf(compiled.doc.colors), {
      pageWidth: plan.canvasWidth,
      pageHeight: plan.canvasHeight,
      scale: plan.contentScale,
      offsetX: plan.offsetX,
      offsetY: plan.offsetY,
      preciseTransform: true,
      background: settings.background,
    });
    if (bytes.byteLength > EMBEDDED_FILE_MAX_BYTES) throw new PresetExportLimitError("the preset file exceeds the 32 MiB export limit; turn off source attachments");
    return { bytes, contentType: "application/pdf", extension: "pdf", warnings: plan.warnings };
  } catch (error) {
    if (error instanceof PresetExportLimitError) throw error;
    if (error instanceof SourceError) throw new PresetExportLimitError(error.message);
    throw error;
  }
}
