import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import type { Document } from "@dg/model";
import { itemBounds, layoutGantt, layoutGraph, layoutMindmap, recordSize, schedule, topicTree, type Scene, type ShapeItem, type TextItem } from "../src/index.ts";

const EXAMPLES = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples");

function example(name: string): Document {
  return parse(readFileSync(join(EXAMPLES, name), "utf8")).doc;
}

function diagram(source: string): Document {
  const { doc, diagnostics } = parse(source);
  expect(diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  return doc;
}

function inside(scene: Scene): void {
  for (const item of scene.items) {
    const bounds = itemBounds(item);
    expect(bounds.minX).toBeGreaterThanOrEqual(0);
    expect(bounds.maxX).toBeLessThanOrEqual(scene.width);
    expect(bounds.maxY).toBeLessThanOrEqual(scene.height);
  }
}

describe("records", () => {
  it("grows with columns and member text", () => {
    const small = recordSize(diagram("er\ntable t {\n  id uuid pk\n}").nodes[0]!);
    const large = recordSize(diagram("er\ntable t {\n  id uuid pk\n  a_long_column_name timestamptz null\n  b text\n}").nodes[0]!);
    expect(large.width).toBeGreaterThan(small.width);
    expect(large.height).toBeGreaterThan(small.height);
  });

  it("draws crow's foot ends on ER relations", async () => {
    const scene = await layoutGraph(example("orders-schema.dg"));
    const ends = scene.items.flatMap((item) => (item.kind === "line" && item.ends ? [`${item.ends.start}/${item.ends.end}`] : []));
    expect(ends).toEqual(["one/zero-or-many", "one/zero-or-many", "one/one-or-many"]);
    inside(scene);
  });

  it("puts the parent of an inheritance above its children", async () => {
    const scene = await layoutGraph(diagram("class\nclass Animal\nclass Dog\nDog --|> Animal"));
    const titles = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role === "record-title");
    const y = (name: string) => titles.find((item) => item.lines[0] === name)!.y;
    expect(y("Animal")).toBeLessThan(y("Dog"));
    const line = scene.items.find((item) => item.kind === "line" && item.role === "edge");
    expect(line?.kind === "line" && line.ends?.end).toBe("triangle");
  });

  it("separates class attributes from methods", async () => {
    const scene = await layoutGraph(diagram("class\nclass A {\n  +x: int\n  +go(): void\n}"));
    expect(scene.items.filter((item) => item.role === "record-rule")).toHaveLength(1);
  });
});

describe("mind maps", () => {
  it("gives each top-level branch its own tone", () => {
    const tree = topicTree(diagram("mindmap\nroot\n  a\n    a1\n  b\n    b1"));
    expect(tree.map((entry) => [entry.node.label, entry.depth, entry.tone])).toEqual([
      ["root", 0, -1],
      ["a", 1, 0],
      ["a1", 2, 0],
      ["b", 1, 1],
      ["b1", 2, 1],
    ]);
  });

  it("lays children to the right of their parent", async () => {
    const scene = await layoutMindmap(example("launch-mindmap.dg"));
    const topics = scene.items.filter((item): item is ShapeItem => item.kind === "shape");
    const root = topics[0]!;
    expect(topics.slice(1).every((topic) => topic.x > root.x + root.width)).toBe(true);
    inside(scene);
  });
});

describe("gantt", () => {
  it("schedules from dependencies, explicit dates and document order", () => {
    const plan = schedule(diagram("gantt\nstart 2026-11-02\ntask a 2d\ntask b 1w\ntask c 3d after a\ntask d 1d on 2026-11-10\nmilestone m after b, c"));
    expect(plan.items.map((item) => [item.id, item.start, item.end])).toEqual([
      ["a", 0, 2],
      ["b", 2, 9],
      ["c", 2, 5],
      ["d", 8, 9],
      ["m", 9, 9],
    ]);
  });

  it("handles tasks that depend on later ones", () => {
    const plan = schedule(diagram("gantt\ntask b 2d after a\ntask a 3d on 2026-01-05"));
    expect(plan.items.map((item) => [item.id, item.start])).toEqual([
      ["b", 3],
      ["a", 0],
    ]);
  });

  it("labels the axis with dates or day numbers", () => {
    const dated = layoutGantt(example("launch-plan.dg"));
    const relative = layoutGantt(diagram("gantt\ntask a 3d"));
    const first = (scene: Scene) => scene.items.find((item): item is TextItem => item.kind === "text" && item.role === "axis-label")!;
    expect(first(dated).lines[0]).toBe("Nov 2");
    expect(first(relative).lines[0]).toBe("Day 1");
    inside(dated);
  });
});
