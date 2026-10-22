import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import type { Document } from "@dg/model";
import {
  clipToDiamond,
  itemBounds,
  layoutGraph,
  longestSegmentMidpoint,
  visibleGraph,
  type Scene,
  type ShapeItem,
  type TextItem,
} from "../src/index.ts";

const EXAMPLES = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples");

function example(name: string): Document {
  return parse(readFileSync(join(EXAMPLES, name), "utf8")).doc;
}

function diagram(source: string): Document {
  const { doc, diagnostics } = parse(source);
  expect(diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  return doc;
}

function nodeBox(scene: Scene, label: string): ShapeItem {
  const index = scene.items.findIndex((item) => item.kind === "text" && item.role === "node-label" && item.lines.join(" ") === label);
  const shape = scene.items[index - 1];
  if (!shape || shape.kind !== "shape") throw new Error(`no node labelled ${label}`);
  return shape;
}

describe("visible graph", () => {
  const model = example("system.dg");

  it("shows everything when the view lists nothing", () => {
    const { nodes, edges } = visibleGraph(diagram("architecture"), { nodes: model.nodes, edges: model.edges });
    expect(nodes).toHaveLength(model.nodes.length);
    expect(edges).toHaveLength(model.edges.length);
  });

  it("keeps the groups around shown nodes and drops edges to hidden ones", () => {
    const doc = { ...diagram("architecture\nuse ./system.dg\nshow checkout, redis"), uses: ["./system.dg"] };
    const { nodes, edges } = visibleGraph(doc, { nodes: model.nodes, edges: model.edges });
    expect(nodes.map((node) => node.id).sort()).toEqual(["checkout", "cluster", "redis"]);
    expect(edges.map((edge) => `${edge.from}->${edge.to}`)).toEqual(["checkout->redis"]);
  });

  it("shows a group's children when the group is shown, minus hidden ones", () => {
    const doc = { ...diagram("architecture\nuse ./system.dg\nshow cluster\nhide api"), uses: ["./system.dg"] };
    const { nodes } = visibleGraph(doc, { nodes: model.nodes, edges: model.edges });
    expect(nodes.map((node) => node.id).sort()).toEqual(["checkout", "cluster", "fulfil"]);
  });
});

describe("graph layout", () => {
  it("is deterministic", async () => {
    const doc = example("assign-ticket.dg");
    expect(JSON.stringify(await layoutGraph(doc))).toBe(JSON.stringify(await layoutGraph(doc)));
  });

  it("lays a flow out top to bottom by default", async () => {
    const scene = await layoutGraph(example("assign-ticket.dg"));
    const start = nodeBox(scene, "New support ticket");
    const decision = nodeBox(scene, "An agent free with the right skills?");
    expect(decision.shape).toBe("decision");
    expect(start.shape).toBe("terminal");
    expect(decision.y).toBeGreaterThan(start.y + start.height);
  });

  it("lays a flow out left to right when asked", async () => {
    const scene = await layoutGraph(diagram("flow\ndirection right\nstep a \"A\"\nstep b \"B\"\na -> b"));
    const a = nodeBox(scene, "A");
    const b = nodeBox(scene, "B");
    expect(b.x).toBeGreaterThan(a.x + a.width);
  });

  it("puts group children inside the group box", async () => {
    const model = example("system.dg");
    const scene = await layoutGraph(model);
    const group = scene.items.find((item): item is ShapeItem => item.kind === "shape" && item.role === "group")!;
    for (const label of ["API", "Checkout", "Fulfilment worker"]) {
      const box = nodeBox(scene, label);
      expect(box.x).toBeGreaterThan(group.x);
      expect(box.y).toBeGreaterThan(group.y);
      expect(box.x + box.width).toBeLessThan(group.x + group.width);
      expect(box.y + box.height).toBeLessThan(group.y + group.height);
    }
  });

  it("labels every edge that has a label", async () => {
    const scene = await layoutGraph(example("assign-ticket.dg"));
    const labels = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role === "edge-label");
    expect(labels.map((item) => item.lines.join(" ")).sort()).toEqual(["no", "yes"]);
  });

  it("keeps every item inside the scene", async () => {
    const scene = await layoutGraph(example("system.dg"));
    for (const item of scene.items) {
      const bounds = itemBounds(item);
      expect(bounds.minX).toBeGreaterThanOrEqual(0);
      expect(bounds.minY).toBeGreaterThanOrEqual(0);
      expect(bounds.maxX).toBeLessThanOrEqual(scene.width);
      expect(bounds.maxY).toBeLessThanOrEqual(scene.height);
    }
  });
});

describe("edge geometry", () => {
  const box = { x: 0, y: 0, width: 200, height: 100 };

  it("moves a vertical end onto the diamond", () => {
    expect(clipToDiamond({ x: 100, y: 100 }, { x: 100, y: 150 }, box)).toEqual({ x: 100, y: 100 });
    expect(clipToDiamond({ x: 150, y: 100 }, { x: 150, y: 150 }, box)).toEqual({ x: 150, y: 75 });
  });

  it("moves a horizontal end onto the diamond", () => {
    expect(clipToDiamond({ x: 200, y: 25 }, { x: 260, y: 25 }, box)).toEqual({ x: 150, y: 25 });
  });

  it("puts a label at the middle of the longest segment", () => {
    expect(longestSegmentMidpoint([{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 100, y: 10 }])).toEqual({ x: 50, y: 10 });
  });
});
