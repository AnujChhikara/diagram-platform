import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { compile, layout, RENDERER_VERSION, toSvg } from "../src/portable.ts";

const svgHash = async (source: string): Promise<string> => {
  const compiled = compile({ "regression.dg": source }, "regression.dg");
  expect(compiled.ok).toBe(true);
  const scene = await layout(compiled);
  return createHash("sha256").update(toSvg(scene)).digest("hex");
};

it("versions the tree-only renderer change", () => {
  expect(RENDERER_VERSION).toBe("2");
});

it("keeps WBS and orgchart SVG bytes unchanged", async () => {
  expect(await svgHash(`wbs
item root "Release" {
  item api "Build API"
  item ui "Build UI"
}`)).toBe("cead5f4e764f6b3066182eb44ffdf600384204498233c3d180dbc232beda9ea1");
  expect(await svgHash(`orgchart
A, CEO
  B, CTO
  C, CFO`)).toBe("459b781a1903b18416b0a6936b964f048a4fc010f4dd5049236def4f772f4efb");
});
