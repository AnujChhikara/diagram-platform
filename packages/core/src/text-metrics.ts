import type { Scene, TextItem } from "@dg/layout";

/** CSS absolute units: 1pt = 1/72in and 1px = 1/96in, so 1pt = 4/3 CSS px. https://www.w3.org/TR/css-values-4/#absolute-lengths */
export const CSS_PX_PER_PT = 4 / 3;

/** A placement box in CSS px. Undefined dimensions are unconstrained. */
export type PlacementBox = { width?: number | undefined; height?: number | undefined };

/** Scale that fits the scene inside the box. Never upscales, so small diagrams keep their natural size. */
export function placementScale(scene: Scene, box: PlacementBox): number {
  let scale = 1;
  if (box.width !== undefined && box.width > 0 && scene.width > 0) scale = Math.min(scale, box.width / scene.width);
  if (box.height !== undefined && box.height > 0 && scene.height > 0) scale = Math.min(scale, box.height / scene.height);
  return scale;
}

/**
 * Smallest non-title text, in pt, once the scene is placed in the box at CSS px scale.
 * Independent of raster density: exports at 2× or 3× do not make text larger on the page.
 * Undefined when the scene has no such text.
 */
export function smallestTextPoints(scene: Scene, box: PlacementBox): number | undefined {
  const sizes = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role !== "title").map((text) => text.size);
  if (sizes.length === 0) return undefined;
  const px = Math.min(...sizes) * placementScale(scene, box);
  return Math.round((px / CSS_PX_PER_PT) * 10) / 10;
}
