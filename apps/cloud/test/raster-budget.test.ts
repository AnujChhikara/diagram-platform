import { expect, it } from "vitest";
import { compile, layout } from "@dg/core/portable";
import { assertRasterBudget, docsBudgetScale, svgDimensions, viewBudgetScale, MIN_VIEW_SCALE, RASTER_DOWNSCALE_WARNING } from "../src/raster-budget.ts";
it("rejects extreme valid layout pins without rasterizing", async () => {
  const compiled = compile({"large.dg":'flow\nstep a "A"\nstep b "B"\na -> b\n\n@layout\npin a 0 0\npin b 100000 100000\n'},"large.dg");
  expect(compiled.ok).toBe(true);
  const scene = await layout(compiled);
  expect(() => assertRasterBudget(scene.width,scene.height,2)).toThrow(/too large/);
});
it.each([[Infinity,200,1],[NaN,200,1],[200,200,0],[200,200,-1],[8193,1,1],[3000,3000,1]])("rejects invalid/oversized dimensions %j",(w,h,s)=>expect(()=>assertRasterBudget(w,h,s)).toThrow());
it("accepts common PNG exports and safely shrinks tall Docs output",()=>{
  expect(()=>assertRasterBudget(713,594,2)).not.toThrow();
  const scale=docsBudgetScale(1000,90000,1.872);
  expect(()=>assertRasterBudget(1000,90000,scale)).not.toThrow();
});
it("reads generated root dimensions, not nested shapes",()=>{
  expect(svgDimensions('<svg width="713" height="594"><rect width="1000000"/></svg>')).toEqual({width:713,height:594});
  expect(()=>svgDimensions('<svg><rect width="100" height="100"/></svg>')).toThrow();
});
it("reduces scale for a 10182x538 scene at requested scale 2 to fit side and pixel limits", () => {
  const { scale, scaledDown, warning } = viewBudgetScale(10182, 538, 2);
  expect(scaledDown).toBe(true);
  expect(scale).toBeLessThan(2);
  expect(scale).toBeGreaterThanOrEqual(MIN_VIEW_SCALE);
  const w = Math.ceil(10182 * scale);
  const h = Math.ceil(538 * scale);
  expect(w).toBeLessThanOrEqual(8192);
  expect(w * h).toBeLessThanOrEqual(4_000_000);
  expect(warning).toBe(RASTER_DOWNSCALE_WARNING);
  expect(warning).toMatch(/scaled down to fit/i);
  expect(warning).toMatch(/svg for full detail/i);
});
it("keeps requested scale 2 for a small scene", () => {
  expect(viewBudgetScale(713, 594, 2)).toEqual({ scale: 2, scaledDown: false });
});
it("rejects impossible scenes where even the floor scale exceeds budget", () => {
  expect(() => viewBudgetScale(40000, 40000, 2)).toThrow(/too large/);
});
