import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { WRAP_WIDTH, itemBounds, layoutLanes, layoutTimeline, wrapRows, type ShapeItem, type TextItem } from "../src/index.ts";

describe("wrapRows", () => {
  it("keeps everything on one row when it fits", () => {
    expect(wrapRows([100, 100, 100], 20, 400)).toEqual([[0, 1, 2]]);
  });

  it("balances the rows instead of leaving a short last one", () => {
    expect(wrapRows([100, 100, 100, 100, 100], 20, 400)).toEqual([
      [0, 1, 2],
      [3, 4],
    ]);
    expect(wrapRows([100, 100, 100, 100], 20, 400)).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it("gives an item wider than the limit a row of its own", () => {
    expect(wrapRows([50, 500, 50], 20, 400)).toEqual([[0], [1], [2]]);
  });
});

const years = Array.from({ length: 12 }, (_, index) => `${2010 + index}: Event ${index + 1}`).join("\n");

describe("long timelines", () => {
  it("wrap onto several rows that each fit the page", () => {
    const scene = layoutTimeline(parse(`timeline\n${years}`).doc);
    const axes = scene.items.filter((item) => item.kind === "line" && item.role === "edge");
    expect(axes.length).toBeGreaterThan(1);
    expect(scene.width).toBeLessThanOrEqual(WRAP_WIDTH + 100);
  });

  it("repeat a section's band on every row it spans", () => {
    const scene = layoutTimeline(parse(`timeline\nsection Decade\n${years}`).doc);
    const labels = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role === "section-label");
    expect(labels.length).toBeGreaterThan(1);
    expect(new Set(labels.map((label) => label.lines[0]))).toEqual(new Set(["Decade"]));
  });
});

const chain = Array.from({ length: 10 }, (_, index) => `  step s${index} "Step number ${index}"`).join("\n");
const arrows = Array.from({ length: 9 }, (_, index) => `s${index} -> s${index + 1}`).join("\n");

describe("long swimlanes", () => {
  it("wrap into rows joined by numbered connectors", async () => {
    const scene = await layoutLanes(parse(`swimlane\nlane a "A" {\n${chain}\n}\nlane b "B" {\n  step other\n}\n${arrows}`).doc);
    const connectors = scene.items.filter((item): item is ShapeItem => item.kind === "shape" && item.shape === "connector");
    const numbers = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role === "connector-label").map((item) => item.lines[0]);
    expect(connectors.length).toBeGreaterThanOrEqual(2);
    expect(connectors.length % 2).toBe(0);
    expect(numbers.filter((number) => number === "1")).toHaveLength(2);
    expect(scene.width).toBeLessThanOrEqual(WRAP_WIDTH + 100);
    const lanes = scene.items.filter((item): item is ShapeItem => item.kind === "shape" && item.shape === "lane");
    for (const connector of connectors) {
      const box = itemBounds(connector);
      expect(lanes.some((lane) => box.minX >= lane.x + (lane.header ?? 0) && box.maxX <= lane.x + lane.width && box.minY >= lane.y && box.maxY <= lane.y + lane.height)).toBe(true);
    }
  });

  it("stay on one row when short", async () => {
    const scene = await layoutLanes(parse('swimlane\nlane a "A" {\n  step x\n  step y\n}\nx -> y').doc);
    expect(scene.items.some((item) => item.kind === "shape" && item.shape === "connector")).toBe(false);
  });
});
