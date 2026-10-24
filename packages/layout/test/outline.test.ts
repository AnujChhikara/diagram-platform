import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { itemBounds, layoutTreeOutline, type Scene, type ShapeItem, type TextItem } from "../src/index.ts";

function tree(source: string) {
  const result = parse(source);
  expect(result.diagnostics).toEqual([]);
  return result.doc;
}

function finiteAndEnclosed(scene: Scene): void {
  expect(Number.isFinite(scene.width)).toBe(true);
  expect(Number.isFinite(scene.height)).toBe(true);
  expect(scene.width).toBeGreaterThan(0);
  expect(scene.height).toBeGreaterThan(0);
  for (const item of scene.items) {
    const bounds = itemBounds(item);
    expect(Object.values(bounds).every(Number.isFinite)).toBe(true);
    expect(bounds.minX).toBeGreaterThanOrEqual(-0.01);
    expect(bounds.minY).toBeGreaterThanOrEqual(-0.01);
    expect(bounds.maxX).toBeLessThanOrEqual(scene.width + 0.5);
    expect(bounds.maxY).toBeLessThanOrEqual(scene.height + 0.5);
  }
}

describe("tree outline layout", () => {
  it("keeps every node and parent link in stable source-order DFS with one owned connector per non-root node", () => {
    const doc = tree(`tree "Files"
item root "repo" {
  item apps "apps" {
    item web "web"
    item cloud "cloud"
  }
  item packages "packages" {
    item core "core"
  }
}`);
    const scene = layoutTreeOutline(doc);
    const shapes = scene.items.filter((item): item is ShapeItem => item.kind === "shape" && item.role === "member");
    const labels = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role === "member-name");
    const connectors = scene.items.filter((item) => item.kind === "line" && item.role === "edge");
    const depthFirstIds = ["root", "apps", "web", "cloud", "packages", "core"];

    expect(shapes).toHaveLength(doc.nodes.length);
    expect(labels.map((label) => label.owner)).toEqual(depthFirstIds);
    expect(connectors).toHaveLength(doc.nodes.length - 1);
    expect(connectors.map((line) => line.kind === "line" ? line.owner : undefined)).toEqual(depthFirstIds.slice(1));
    const shapeById = new Map(labels.map((label, index) => [label.owner!, shapes[index]!]));
    for (const node of doc.nodes) {
      if (!node.parent) continue;
      const parent = shapeById.get(node.parent)!;
      const child = shapeById.get(node.id)!;
      const connector = connectors.find((item) => item.kind === "line" && item.owner === node.id)!;
      expect(connector.kind).toBe("line");
      if (connector.kind !== "line") continue;
      expect(connector.points[0]!.x).toBe(parent.x);
      expect(connector.points[0]!.y).toBeCloseTo(parent.y + parent.height / 2);
      expect(connector.points.at(-1)!.x).toBe(child.x);
      expect(connector.points.at(-1)!.y).toBeCloseTo(child.y + child.height / 2);
    }
    finiteAndEnclosed(scene);
  });

  it("wraps long and multiline labels without clipping and does not mutate its document", () => {
    const doc = tree(`tree
item root "Root label with enough words to wrap across the available row width" {
  item child "A child label that also needs to wrap because it contains many descriptive words" 
}`);
    doc.nodes[0]!.label = "Root label\ncontinues on another line with enough words to wrap cleanly";
    const before = JSON.stringify(doc);
    const first = layoutTreeOutline(doc);
    const second = layoutTreeOutline(doc);
    expect(JSON.stringify(doc)).toBe(before);
    expect(first).toEqual(second);

    const labels = first.items.filter((item): item is TextItem => item.kind === "text" && item.role === "member-name");
    const root = labels.find((label) => label.owner === "root")!;
    expect(root.lines.length).toBeGreaterThan(1);
    expect(root.lines.join(" ")).toContain("continues on another line");
    expect(labels.find((label) => label.owner === "child")!.lines.join(" ")).toContain("descriptive words");

    const shapes = first.items.filter((item): item is ShapeItem => item.kind === "shape" && item.role === "member");
    for (const label of labels) {
      const shape = shapes[labels.indexOf(label)]!;
      const textBounds = itemBounds(label);
      expect(textBounds.minX).toBeGreaterThanOrEqual(shape.x);
      expect(textBounds.maxX).toBeLessThanOrEqual(shape.x + shape.width + 0.5);
      expect(textBounds.minY).toBeGreaterThanOrEqual(shape.y);
      expect(textBounds.maxY).toBeLessThanOrEqual(shape.y + shape.height + 0.5);
    }
    finiteAndEnclosed(first);
  });

  it("gives each depth its own connector track so deep routes never merge into shallower trunks", () => {
    const doc = tree(`tree
item root "root" {
  item a "a" {
    item a1 "a1" {
      item a2 "a2" {
        item a3 "a3" {
          item a4 "a4" {
            item a5 "a5" {
              item a6 "a6" {
                item a7 "a7" {
                  item a8 "a8"
                }
              }
            }
          }
        }
      }
    }
  }
  item b "b" {
    item b1 "b1"
  }
}`);
    const parentOf = new Map(doc.nodes.map((node) => [node.id, node.parent]));
    const depthOf = (id: string): number => (parentOf.get(id) === undefined ? 0 : 1 + depthOf(parentOf.get(id)!));
    const scene = layoutTreeOutline(doc);
    const verticals = scene.items
      .filter((item) => item.kind === "line" && item.role === "edge")
      .map((item) => {
        if (item.kind !== "line") throw new Error("unreachable");
        const [, top, bottom] = item.points;
        return { owner: item.owner!, x: top!.x, minY: Math.min(top!.y, bottom!.y), maxY: Math.max(top!.y, bottom!.y) };
      });

    expect(verticals).toHaveLength(doc.nodes.length - 1);
    const depthByTrack = new Map<number, number>();
    for (const segment of verticals) {
      const depth = depthOf(segment.owner);
      const seen = depthByTrack.get(segment.x);
      if (seen !== undefined) expect(seen).toBe(depth);
      depthByTrack.set(segment.x, depth);
    }
    expect(depthByTrack.size).toBe(9);

    for (let i = 0; i < verticals.length; i++) {
      for (let j = i + 1; j < verticals.length; j++) {
        const first = verticals[i]!;
        const second = verticals[j]!;
        if (first.x !== second.x) continue;
        const overlap = Math.min(first.maxY, second.maxY) - Math.max(first.minY, second.minY);
        if (overlap <= 0.01) continue;
        expect(parentOf.get(first.owner)).toBe(parentOf.get(second.owner));
      }
    }
    finiteAndEnclosed(scene);
  });

  it("handles an empty tree and a valid maximum-depth tree", () => {
    const empty = tree("tree");
    const emptyScene = layoutTreeOutline(empty);
    expect(emptyScene.items.some((item) => item.kind === "text" && item.lines.includes("No items yet"))).toBe(true);
    finiteAndEnclosed(emptyScene);

    const count = 32;
    const deepSource = `tree\n${Array.from({ length: count }, (_, index) => `${"  ".repeat(index + 1)}item n${index}${index === count - 1 ? "" : " {"}`).join("\n")}\n${"  }\n".repeat(count - 1)}`;
    const deep = tree(deepSource);
    expect(deep.nodes).toHaveLength(count);
    const deepScene = layoutTreeOutline(deep);
    expect(deepScene.items.filter((item) => item.kind === "shape" && item.role === "member")).toHaveLength(count);
    expect(deepScene.items.filter((item) => item.kind === "line" && item.role === "edge")).toHaveLength(count - 1);
    finiteAndEnclosed(deepScene);
  });
});
