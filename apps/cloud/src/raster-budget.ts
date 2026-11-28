import { HttpError } from "./http.ts";

// Keep decoded RGBA, rasterizer working memory and encoded output within Worker memory.
export const MAX_RASTER_PIXELS = 4_000_000;
export const MAX_RASTER_SIDE = 8192;
export const MIN_VIEW_SCALE = 0.25;
export const RASTER_DOWNSCALE_WARNING = "image was scaled down to fit; download SVG for full detail";

export function assertRasterBudget(width: number, height: number, scale: number): void {
  const w = Math.ceil(width * scale);
  const h = Math.ceil(height * scale);
  if (![width,height,scale,w,h].every((value) => Number.isFinite(value) && value > 0) || w > MAX_RASTER_SIDE || h > MAX_RASTER_SIDE || w * h > MAX_RASTER_PIXELS) {
    throw new HttpError(413, "image is too large to export in the cloud (maximum 4 million pixels and 8,192 pixels per side); reduce the scale, remove distant pins, or download SVG");
  }
}

export function fitsRasterBudget(width: number, height: number, scale: number): boolean {
  const w = Math.ceil(width * scale);
  const h = Math.ceil(height * scale);
  return (
    [width, height, scale, w, h].every((value) => Number.isFinite(value) && value > 0) &&
    w <= MAX_RASTER_SIDE &&
    h <= MAX_RASTER_SIDE &&
    w * h <= MAX_RASTER_PIXELS
  );
}

export function viewBudgetScale(
  width: number,
  height: number,
  requestedScale: number = 2,
): { scale: number; scaledDown: boolean; warning?: string } {
  if (fitsRasterBudget(width, height, requestedScale)) {
    return { scale: requestedScale, scaledDown: false };
  }
  const floor = Math.min(MIN_VIEW_SCALE, requestedScale);
  if (!fitsRasterBudget(width, height, floor)) {
    assertRasterBudget(width, height, floor);
  }
  const upperBound = Math.min(
    requestedScale,
    MAX_RASTER_SIDE / width,
    MAX_RASTER_SIDE / height,
    Math.sqrt(MAX_RASTER_PIXELS / (width * height)),
  );
  if (fitsRasterBudget(width, height, upperBound)) {
    return { scale: upperBound, scaledDown: true, warning: RASTER_DOWNSCALE_WARNING };
  }
  let low = floor;
  let high = upperBound;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (fitsRasterBudget(width, height, mid)) {
      low = mid;
    } else {
      high = mid;
    }
  }
  if (!fitsRasterBudget(width, height, low)) {
    assertRasterBudget(width, height, floor);
  }
  return { scale: low, scaledDown: true, warning: RASTER_DOWNSCALE_WARNING };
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
