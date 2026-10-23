import { HttpError } from "./http.ts";

// Keep decoded RGBA, rasterizer working memory and encoded output within Worker memory.
export const MAX_RASTER_PIXELS = 4_000_000;
export const MAX_RASTER_SIDE = 8192;

export function assertRasterBudget(width: number, height: number, scale: number): void {
  const w = Math.ceil(width * scale);
  const h = Math.ceil(height * scale);
  if (![width,height,scale,w,h].every((value) => Number.isFinite(value) && value > 0) || w > MAX_RASTER_SIDE || h > MAX_RASTER_SIDE || w * h > MAX_RASTER_PIXELS) {
    throw new HttpError(413, "image is too large to export in the cloud (maximum 4 million pixels and 8,192 pixels per side); reduce the scale, remove distant pins, or download SVG");
  }
}

/** Only generated SVG enters this path; reject malformed dimensions before resvg allocates memory. */
export function svgDimensions(svg: string): { width: number; height: number } {
  const root = /^<svg\b[^>]*>/.exec(svg)?.[0] ?? "";
  const width = Number(/\bwidth="([\d.eE+-]+)"/.exec(root)?.[1]);
  const height = Number(/\bheight="([\d.eE+-]+)"/.exec(root)?.[1]);
  if (![width,height].every((value) => Number.isFinite(value) && value > 0)) throw new HttpError(413, "image has invalid dimensions");
  return { width, height };
}

export function docsBudgetScale(width: number, height: number, scale: number): number {
  return Math.min(scale, (MAX_RASTER_SIDE - 1) / width, (MAX_RASTER_SIDE - 1) / height, Math.sqrt((MAX_RASTER_PIXELS - 2 * MAX_RASTER_SIDE) / (width * height)));
}
