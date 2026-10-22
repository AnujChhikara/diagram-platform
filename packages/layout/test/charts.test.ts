import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { formatAmount, layoutGraph, layoutQuadrant, layoutSankey, layoutVenn, sankeyColumns, vennRegionKey, type BandItem, type ShapeItem, type TextItem } from "../src/index.ts";

const shapes = (items: readonly unknown[], shape: string): ShapeItem[] => (items as ShapeItem[]).filter((item) => item.kind === "shape" && item.shape === shape);
const texts = (items: readonly unknown[], role: string): TextItem[] => (items as TextItem[]).filter((item) => item.kind === "text" && item.role === role);

describe("icons in graph nodes", () => {
  it("draws a tile and a caption with the service name", async () => {
    const scene = await layoutGraph(parse('architecture\nservice a "Orders" icon=aws-lambda\nstore b "AWS Lambda" icon=aws-lambda\nservice c icon=nope').doc);
    expect(shapes(scene.items, "icon").map((item) => [item.variant, item.glyph])).toEqual([
      ["icon-aws", "function"],
      ["icon-aws", "function"],
    ]);
    expect(texts(scene.items, "node-caption").map((item) => item.lines)).toEqual([["AWS Lambda"]]);
  });
});

describe("quadrant layout", () => {
  it("places points by their coordinates with y going up", () => {
    const scene = layoutQuadrant(parse("quadrant\nlow: 0, 0\nhigh: 1, 1").doc);
    const [low, high] = shapes(scene.items, "point");
    expect(high!.x).toBeGreaterThan(low!.x);
    expect(high!.y).toBeLessThan(low!.y);
    expect(shapes(scene.items, "region")).toHaveLength(4);
  });
});

describe("Sankey layout", () => {
  it("keeps a stage with no outflow next to its source, and sizes bands by amount", () => {
    const doc = parse("sankey\nA -> B: 30\nB -> C: 10\nA -> D: 10").doc;
    expect(Object.fromEntries(sankeyColumns(doc))).toEqual({ a: 0, b: 1, c: 2, d: 1 });
    const bands = layoutSankey(doc).items.filter((item): item is BandItem => item.kind === "band");
    expect(bands).toHaveLength(3);
    expect(bands[0]!.thickness).toBeCloseTo(bands[2]!.thickness * 3);
  });

  it("formats amounts with units", () => {
    expect(formatAmount(1200.5, "$")).toBe("$1,200.5");
    expect(formatAmount(5, "GB")).toBe("5 GB");
    expect(formatAmount(1000, undefined)).toBe("1,000");
  });
});

describe("Venn layout", () => {
  it("draws one circle per set and writes text into its region", () => {
    const doc = parse("venn\nset a\nset b\na & b: both\nb: only b").doc;
    expect(vennRegionKey(doc, ["b", "a"])).toBe("0,1");
    const scene = layoutVenn(doc);
    const [a, b] = shapes(scene.items, "circle");
    const [both, onlyB] = texts(scene.items, "region-label");
    expect(both!.x).toBeCloseTo((a!.x + a!.width / 2 + b!.x + b!.width / 2) / 2);
    expect(onlyB!.x).toBeGreaterThan(b!.x + b!.width / 2);
  });
});
