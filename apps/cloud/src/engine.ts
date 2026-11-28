import { Resvg, initWasm } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import jpeg from "jpeg-js";
import { FONT_FAMILY, provideFonts } from "@dg/fonts";
import { compile, docsScale, layout, paletteOf, presetPlanSvg, sourcePayload, toSvg, PRESET_SVG_MAX_BYTES, type Compiled, type ExportSettings, type Files, type PresetExportPlan } from "@dg/core/portable";
import { embedInPng, SourceError } from "@dg/export/source";
import { EMBEDDED_FILE_MAX_BYTES } from "@dg/export/source-limits";
import interRegular from "../../../packages/fonts/files/Inter-Regular.ttf";
import interSemibold from "../../../packages/fonts/files/Inter-SemiBold.ttf";
import { assertRasterBudget, docsBudgetScale, svgDimensions, viewBudgetScale } from "./raster-budget.ts";
import { HttpError } from "./http.ts";

const JPEG_QUALITY = 90;

provideFonts({ regular: interRegular, semibold: interSemibold });

let wasmReady: Promise<void> | undefined;

function ready(): Promise<void> {
  wasmReady ??= initWasm(resvgWasm);
  return wasmReady;
}

export type RasterRequest = { files: Files; entry: string; theme?: "auto" | "light" | "dark"; scale?: number; docs?: boolean; format?: "png" | "jpeg" | "pdf"; source?: boolean };

export type Raster = { bytes: Uint8Array; contentType: string; warnings?: string[] };
export type CloudPresetFile = Raster & { extension: "svg" | "png" | "jpg"; warnings: string[] };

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

/** Generate a destination-aware file from the API's shared plan; no source or scene escapes as JSON. */
export async function renderPresetFile(
  compiled: Compiled,
  scene: Awaited<ReturnType<typeof layout>>,
  settings: ExportSettings,
  plan: PresetExportPlan,
): Promise<CloudPresetFile> {
  try {
    const source = settings.source && settings.format !== "jpeg" ? sourcePayload(compiled) : undefined;
    const svg = presetPlanSvg(scene, settings, plan, settings.format === "svg" ? source : undefined, paletteOf(compiled.doc.colors));
    if (new TextEncoder().encode(svg).byteLength > PRESET_SVG_MAX_BYTES) throw new HttpError(413, "the preset SVG exceeds the 8 MiB export limit; turn off embedded fonts or source");
    if (settings.format === "svg") return { bytes: new TextEncoder().encode(svg), contentType: "image/svg+xml; charset=utf-8", extension: "svg", warnings: plan.warnings };
    if (settings.format === "pdf") throw new HttpError(501, "PDF export isn't available in the cloud runtime; use a local export");

    assertRasterBudget(plan.canvasWidth, plan.canvasHeight, plan.scale);
    const image = await rasterise(svg, plan.scale);
    if (settings.format === "jpeg") {
      const encoded = jpeg.encode({ data: image.pixels, width: image.width, height: image.height }, JPEG_QUALITY);
      if (encoded.data.byteLength > EMBEDDED_FILE_MAX_BYTES) throw new HttpError(413, "the preset raster file exceeds the 32 MiB export limit; reduce its canvas density");
      return { bytes: encoded.data, contentType: "image/jpeg", extension: "jpg", warnings: plan.warnings };
    }
    const png = image.asPng();
    const bytes = settings.source && source !== undefined ? embedInPng(Buffer.from(png), source) : png;
    if (bytes.byteLength > EMBEDDED_FILE_MAX_BYTES) throw new HttpError(413, "the preset raster file exceeds the 32 MiB export limit; reduce its canvas density");
    return { bytes, contentType: "image/png", extension: "png", warnings: plan.warnings };
  } catch (error) {
    if (error instanceof SourceError) throw new HttpError(413, error.message);
    throw error;
  }
}

export async function renderRaster(request: RasterRequest): Promise<Raster | { ok: false; kind: string; diagnostics: unknown[] }> {
  if (request.format === "pdf") throw new HttpError(501, "PDF export isn't available in the cloud yet; download SVG or PNG");
  const compiled = compile(request.files, request.entry);
  if (!compiled.ok) return { ok: false, kind: compiled.doc.kind, diagnostics: compiled.diagnostics };
  const scene = await layout(compiled);
  const requestedScale = request.docs ? docsBudgetScale(scene.width, scene.height, docsScale(scene.width, scene.height)) : (request.scale ?? 2);
  const { scale, warning } = viewBudgetScale(scene.width, scene.height, requestedScale);
  const theme = request.theme === "dark" ? "dark" : "light";
  assertRasterBudget(scene.width, scene.height, scale);
  const image = await rasterise(toSvg(scene, theme, { palette: paletteOf(compiled.doc.colors) }), scale);
  const warnings = warning ? [warning] : [];
  if (request.format === "jpeg") {
    const encoded = jpeg.encode({ data: image.pixels, width: image.width, height: image.height }, JPEG_QUALITY);
    return { bytes: encoded.data, contentType: "image/jpeg", warnings };
  }
  const png = image.asPng();
  const bytes = request.source === false ? png : embedInPng(Buffer.from(png), sourcePayload(compiled));
  return { bytes, contentType: "image/png", warnings };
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
