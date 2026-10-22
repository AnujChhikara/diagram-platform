import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { KINDS, type Document } from "@dg/model";
import { itemBounds, layoutLanes, layoutOrgChart, layoutTimeline, periods, splitMember, type Scene, type ShapeItem } from "../src/index.ts";
import { layout } from "../../core/src/render.ts";

function diagram(source: string): Document {
  return parse(source).doc;
}

function inside(scene: Scene): void {
  for (const item of scene.items) {
    const bounds = itemBounds(item);
    expect(bounds.minX).toBeGreaterThanOrEqual(0);
    expect(bounds.maxX).toBeLessThanOrEqual(scene.width + 0.5);
    expect(bounds.maxY).toBeLessThanOrEqual(scene.height + 0.5);
  }
}

describe("every kind lays out", () => {
  it.each(Object.values(KINDS).filter((spec) => !spec.example.includes("use ")))("$name", async (spec) => {
    const doc = diagram(spec.example);
    const scene = await layout({ doc, diagnostics: [], used: { nodes: [], edges: [] }, ok: true, entry: "a.dg", sources: {} });
    expect(scene.items.length).toBeGreaterThan(0);
    inside(scene);
  });
});

describe("swimlanes", () => {
  it("stacks lanes and keeps each step inside its lane", async () => {
    const scene = await layoutLanes(diagram('swimlane\nlane a "A" {\n  step x "X"\n}\nlane b "B" {\n  step y "Y"\n}\nx -> y'));
    const lanes = scene.items.filter((item): item is ShapeItem => item.kind === "shape" && item.shape === "lane");
    const steps = scene.items.filter((item): item is ShapeItem => item.kind === "shape" && item.role === "node");
    expect(lanes).toHaveLength(2);
    expect(lanes[1]!.y).toBeGreaterThanOrEqual(lanes[0]!.y + lanes[0]!.height);
    steps.forEach((step, index) => {
      expect(step.y).toBeGreaterThan(lanes[index]!.y);
      expect(step.y + step.height).toBeLessThan(lanes[index]!.y + lanes[index]!.height);
    });
    expect(steps[1]!.x).toBeGreaterThan(steps[0]!.x + steps[0]!.width);
  });
});

describe("timelines", () => {
  it("groups events that share a period", () => {
    const { periods: list } = periods(diagram("timeline\n2019: a\n2019: b\n2020: c"));
    expect(list.map((period) => [period.when, period.events])).toEqual([
      ["2019", ["a", "b"]],
      ["2020", ["c"]],
    ]);
    inside(layoutTimeline(diagram("timeline\nsection One\n2019: a\n2019: b\nsection Two\n2020: c")));
  });
});

describe("org charts", () => {
  it("splits name and role at the first comma", () => {
    expect(splitMember("Asha Rao, VP, Engineering")).toEqual({ name: "Asha Rao", role: "VP, Engineering" });
    expect(splitMember("Platform team")).toEqual({ name: "Platform team", role: undefined });
  });

  it("puts reports below their manager", async () => {
    const scene = await layoutOrgChart(diagram("orgchart\nA, CEO\n  B, CTO"));
    const [boss, report] = scene.items.filter((item): item is ShapeItem => item.kind === "shape");
    expect(report!.y).toBeGreaterThan(boss!.y + boss!.height);
  });
});

describe("swimlane arrows", () => {
  it("gives arrows that meet at one node their own entry points", async () => {
    const scene = await layoutLanes(diagram('swimlane\nlane a "A" {\n  step x\n  step done\n}\nlane b "B" {\n  step y\n}\nx -> done\ny -> done'));
    const ends = scene.items.filter((item) => item.kind === "line").map((item) => (item as { points: { x: number; y: number }[] }).points.at(-1)!);
    expect(ends).toHaveLength(2);
    expect(ends[0]!.y).not.toBe(ends[1]!.y);
  });
});
