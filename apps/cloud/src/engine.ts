import { Resvg, initWasm } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import jpeg from "jpeg-js";
import { FONT_FAMILY, provideFonts } from "@dg/fonts";
import { compile, docsScale, layout, paletteOf, sourcePayload, toSvg, type Files } from "@dg/core/portable";
import { embedInPng } from "@dg/export/source";
import interRegular from "../../../packages/fonts/files/Inter-Regular.ttf";
import interSemibold from "../../../packages/fonts/files/Inter-SemiBold.ttf";
import { assertRasterBudget, docsBudgetScale, svgDimensions } from "./raster-budget.ts";
import { HttpError } from "./http.ts";

const JPEG_QUALITY = 90;

provideFonts({ regular: interRegular, semibold: interSemibold });

let wasmReady: Promise<void> | undefined;

function ready(): Promise<void> {
  wasmReady ??= initWasm(resvgWasm);
  return wasmReady;
}

export type RasterRequest = { files: Files; entry: string; theme?: "auto" | "light" | "dark"; scale?: number; docs?: boolean; format?: "png" | "jpeg" | "pdf"; source?: boolean };

export type Raster = { bytes: Uint8Array; contentType: string };

async function rasterise(svg: string, scale: number) {
  const {width,height} = svgDimensions(svg);
  assertRasterBudget(width,height,scale);
  await ready();
  const renderer = new Resvg(svg, {
    fitTo: { mode: "zoom", value: scale },
    font: { fontBuffers: [new Uint8Array(interRegular), new Uint8Array(interSemibold)], defaultFontFamily: FONT_FAMILY, loadSystemFonts: false },
  });
  return renderer.render();
}

export async function renderRaster(request: RasterRequest): Promise<Raster | { ok: false; kind: string; diagnostics: unknown[] }> {
  if (request.format === "pdf") throw new HttpError(501, "PDF export isn't available in the cloud yet; download SVG or PNG");
  const compiled = compile(request.files, request.entry);
  if (!compiled.ok) return { ok: false, kind: compiled.doc.kind, diagnostics: compiled.diagnostics };
  const scene = await layout(compiled);
  const scale = request.docs ? docsBudgetScale(scene.width, scene.height, docsScale(scene.width, scene.height)) : (request.scale ?? 2);
  const theme = request.theme === "dark" ? "dark" : "light";
  assertRasterBudget(scene.width, scene.height, scale);
  const image = await rasterise(toSvg(scene, theme, { palette: paletteOf(compiled.doc.colors) }), scale);
  if (request.format === "jpeg") {
    const encoded = jpeg.encode({ data: image.pixels, width: image.width, height: image.height }, JPEG_QUALITY);
    return { bytes: encoded.data, contentType: "image/jpeg" };
  }
  const png = image.asPng();
  const bytes = request.source === false ? png : embedInPng(Buffer.from(png), sourcePayload(compiled));
  return { bytes, contentType: "image/png" };
}

export async function svgFor(files: Files, entry: string): Promise<string | undefined> {
  const compiled = compile(files, entry);
  if (!compiled.ok) return undefined;
  return toSvg(await layout(compiled), "auto", { background: true, embedFonts: true, metadata: sourcePayload(compiled), palette: paletteOf(compiled.doc.colors) });
}

export async function thumbnailFor(svgLight: string): Promise<Uint8Array> {
  const { width, height } = svgDimensions(svgLight);
  return (await rasterise(svgLight, Math.min(1, 640 / width, 480 / height))).asPng();
}

export async function lightSvgFor(files: Files, entry: string): Promise<string | undefined> {
  const compiled = compile(files, entry);
  if (!compiled.ok) return undefined;
  return toSvg(await layout(compiled), "light", { palette: paletteOf(compiled.doc.colors) });
}

export async function themeSvgFor(files: Files, entry: string, theme: "light" | "dark" | "auto", includeSource = false): Promise<string | undefined> {
  const compiled = compile(files, entry);
  if (!compiled.ok) return undefined;
  return toSvg(await layout(compiled), theme, { background: true, embedFonts: true, ...(includeSource ? { metadata: sourcePayload(compiled) } : {}), palette: paletteOf(compiled.doc.colors) });
}

/** Source-free, bounded PNG derived from the exact captured SVG rather than a new layout. */
export async function viewerPng(svg: string): Promise<Uint8Array> {
  const { width, height } = svgDimensions(svg);
  return (await rasterise(svg, docsBudgetScale(width, height, 2))).asPng();
}
