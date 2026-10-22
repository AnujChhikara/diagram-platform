import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { itemBounds, layoutGraph, orthogonalRoute, routeAround, routeHits, type LineItem } from "../src/index.ts";

const SOURCE = 'architecture\ngroup g "G" {\n  service a "A"\n  service b "B"\n}\nservice c "C"\na -> b\nb -> c\n';

async function scene(pins: string) {
  return layoutGraph(parse(`${SOURCE}${pins}`).doc);
}

describe("pinned graph layout", () => {
  it("puts a pinned node's top-left corner at its pin and reports handles", async () => {
    const result = await scene("\n@layout\npin c 900 400\n");
    const c = result.handles!.find((handle) => handle.id === "c")!;
    expect([c.x, c.y, c.pinned]).toEqual([900, 400, true]);
    expect(result.handles!.find((handle) => handle.id === "g")).toMatchObject({ group: true, descendants: ["a", "b"], height: 30 });
  });

  it("moves a pinned group with its children and keeps their inner route", async () => {
    const free = await scene("");
    const moved = await scene("\n@layout\npin g 0 600\n");
    const before = free.handles!.find((handle) => handle.id === "a")!;
    const after = moved.handles!.find((handle) => handle.id === "a")!;
    const group = free.handles!.find((handle) => handle.id === "g")!;
    expect(after.y - before.y).toBeCloseTo(600 - group.y);
    const inner = (items: typeof free.items): LineItem => items.find((item): item is LineItem => item.kind === "line")!;
    const shape = (line: LineItem) => line.points.map((point) => [Math.round(point.x - line.points[0]!.x), Math.round(point.y - line.points[0]!.y)]);
    expect(shape(inner(moved.items))).toEqual(shape(inner(free.items)));
  });

  it("routes around boxes with right-angle segments", () => {
    expect(orthogonalRoute({ x: 0, y: 0, width: 100, height: 40 }, { x: 200, y: 100, width: 100, height: 40 })).toEqual([
      { x: 100, y: 20 },
      { x: 150, y: 20 },
      { x: 150, y: 120 },
      { x: 200, y: 120 },
    ]);
    expect(orthogonalRoute({ x: 0, y: 0, width: 100, height: 40 }, { x: 0, y: 200, width: 100, height: 40 })).toEqual([
      { x: 50, y: 40 },
      { x: 50, y: 200 },
    ]);
  });
});

describe("rank same and routing around boxes", () => {
  it("lines up ranked nodes on the flow axis", async () => {
    const source = "flow\nstart s\nstep a\nstep b\nstep c\nstep r\ns -> a\na -> b\nb -> c\ns -> r\n";
    const free = await layoutGraph(parse(source).doc);
    const ranked = await layoutGraph(parse(`${source}\n@layout\nrank same c r\n`).doc);
    const centre = (scene: typeof free, id: string) => {
      const handle = scene.handles!.find((item) => item.id === id)!;
      return handle.y + handle.height / 2;
    };
    expect(centre(free, "r")).not.toBeCloseTo(centre(free, "c"));
    expect(centre(ranked, "r")).toBeCloseTo(centre(ranked, "c"));
    expect(ranked.handles!.find((item) => item.id === "r")!.pinned).toBe(false);
  });

  it("detours a re-routed edge around boxes in its way", () => {
    const blocker = { x: 100, y: -20, width: 80, height: 80 };
    const route = routeAround({ x: 40, y: 20 }, "right", { x: 300, y: 20 }, "left", [
      { x: 0, y: 0, width: 40, height: 40 },
      { x: 300, y: 0, width: 40, height: 40 },
      blocker,
    ])!;
    expect(routeHits(route, [blocker])).toBe(false);
    expect(route[0]).toEqual({ x: 40, y: 20 });
    expect(route.at(-1)).toEqual({ x: 300, y: 20 });
    for (let index = 1; index < route.length; index++) {
      const [a, b] = [route[index - 1]!, route[index]!];
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }
  });
});

describe("layout fixes from the stricter eval", () => {
  it("moves an unpinned node out from under a pinned one and keeps parallel edges apart", async () => {
    const scene = await layoutGraph(parse('model\nservice api "API"\nstore cache "Cache"\napi -> cache "reads"\napi -> cache "writes"\n\n@layout\npin cache 0 0\npin api 0 0\n').doc);
    expect(scene.handles).toHaveLength(2);
    const free = await layoutGraph(parse('model\nservice api "API"\nstore cache "Cache"\nservice web "Web"\nweb -> api\napi -> cache "reads"\napi -> cache "writes"\n\n@layout\npin cache 0 0\n').doc);
    const [a, b] = ["api", "cache"].map((id) => free.handles!.find((handle) => handle.id === id)!);
    const apart = a!.y >= b!.y + b!.height || b!.y >= a!.y + a!.height || a!.x >= b!.x + b!.width || b!.x >= a!.x + a!.width;
    expect(apart).toBe(true);
    const routes = free.items.filter((item): item is LineItem => item.kind === "line").map((line) => JSON.stringify(line.points));
    expect(new Set(routes).size).toBe(routes.length);
  });

  it("nudges edge labels that would sit on top of each other", async () => {
    const scene = await layoutGraph(parse("state\nstate a\nstate b\na -> b: forward\nb -> a: back\n").doc);
    const labels = scene.items.filter((item) => item.kind === "text" && item.role === "edge-label").map((item) => itemBounds(item));
    const [first, second] = labels;
    const overlap = Math.min(first!.maxX, second!.maxX) - Math.max(first!.minX, second!.minX) > 0 && Math.min(first!.maxY, second!.maxY) - Math.max(first!.minY, second!.minY) > 0;
    expect(overlap).toBe(false);
  });
});
