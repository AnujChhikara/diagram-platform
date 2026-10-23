import { svgToJpeg, svgToPdf, svgToPng, type PdfText } from "@dg/export";
import type { Scene } from "@dg/layout";
import { classColours, textClass, type PaletteOverride, type Theme } from "@dg/render";
import { toSvg } from "./draw.ts";

export { DOCS_MAX_PIXELS, DOCS_PAGE_WIDTH_PX, DOCS_PIXEL_RATIO, canTurn, docsScale, layout, sourcePayload, toSvg, type SvgOutput } from "./draw.ts";

export function toPng(scene: Scene, theme: Exclude<Theme, "auto">, scale: number, source?: string, palette?: PaletteOverride | undefined): Buffer {
  return svgToPng(toSvg(scene, theme, { palette }), source === undefined ? { scale } : { scale, source });
}

export function toJpeg(scene: Scene, theme: Exclude<Theme, "auto">, scale: number, palette?: PaletteOverride | undefined): Buffer {
  return svgToJpeg(toSvg(scene, theme, { palette }), { scale });
}

export function toPdf(scene: Scene, theme: Exclude<Theme, "auto">, sources?: Record<string, string>, palette?: PaletteOverride | undefined): Promise<Buffer> {
  const colours = classColours(toSvg(scene, theme, { palette }));
  const halo = colours.get("halo")?.stroke;
  const texts: PdfText[] = scene.items.flatMap((item) => {
    if (item.kind !== "text") return [];
    const classes = textClass(item).split(" ");
    const fill = classes.map((name) => colours.get(name)?.fill).filter((value) => value !== undefined).at(-1) ?? "#000000";
    const text: PdfText = { x: item.x, y: item.y, lines: item.lines, size: item.size, semibold: item.weight === "semibold", anchor: item.anchor, fill };
    if (item.halo && halo) text.halo = halo;
    return [text];
  });
  const shapes = toSvg({ ...scene, items: scene.items.filter((item) => item.kind !== "text") }, theme, { palette });
  const options = { width: scene.width, height: scene.height, texts, ...(scene.title === undefined ? {} : { title: scene.title }), ...(sources === undefined ? {} : { attachments: sources }) };
  return svgToPdf(shapes, options);
}
