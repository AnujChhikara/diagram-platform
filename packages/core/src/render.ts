import { svgToJpeg, svgToPdf, svgToPng, type PdfText } from "@dg/export";
import type { Scene } from "@dg/layout";
import { classColours, num, textClass, type PaletteOverride, type Theme } from "@dg/render";
import { toSvg } from "./draw.ts";
import type { PresetMargins } from "./presets.ts";

export { DOCS_MAX_PIXELS, DOCS_PAGE_WIDTH_PX, DOCS_PIXEL_RATIO, canTurn, docsScale, layout, sourcePayload, toSvg, type SvgOutput } from "./draw.ts";

export type PdfPageOptions = {
  pageWidth?: number | undefined;
  pageHeight?: number | undefined;
  margins?: PresetMargins | undefined;
  /** Explicit diagram scale. If omitted, the diagram is scaled to fit the printable area. */
  scale?: number | undefined;
  background?: boolean | undefined;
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
  const transform = `translate(${num(margins.left)} ${num(margins.top)}) scale(${num(scale)})`;

  const svgOptions = { palette, background, width: pageWidth, height: pageHeight, transform };
  const fullSvg = toSvg(scene, theme, svgOptions);
  const colours = classColours(fullSvg);
  const halo = colours.get("halo")?.stroke;
  const texts: PdfText[] = scene.items.flatMap((item) => {
    if (item.kind !== "text") return [];
    const classes = textClass(item).split(" ");
    const fill = classes.map((name) => colours.get(name)?.fill).filter((value) => value !== undefined).at(-1) ?? "#000000";
    const text: PdfText = {
      x: item.x * scale + margins.left,
      y: item.y * scale + margins.top,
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
