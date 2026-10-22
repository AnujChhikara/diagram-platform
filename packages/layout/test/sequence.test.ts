import { describe, expect, it } from "vitest";
import { measureText } from "@dg/fonts";
import { parse } from "@dg/dsl";
import type { Document, Node } from "@dg/model";
import { itemBounds, layoutSequence, type Scene, type SceneItem, type ShapeItem } from "../src/index.ts";

function sequence(source: string): Document {
  const { doc, diagnostics } = parse(source);
  expect(diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  return doc;
}

function shapes(scene: Scene, role: SceneItem["role"]): ShapeItem[] {
  return scene.items.filter((item): item is ShapeItem => item.kind === "shape" && item.role === role);
}

function centers(scene: Scene): number[] {
  const boxes = shapes(scene, "participant");
  return boxes.slice(0, boxes.length / 2).map((box) => box.x + box.width / 2);
}

describe("sequence layout", () => {
  it("is deterministic", () => {
    const doc = sequence("sequence \"T\"\na -> b: hello\nalt ok\n  b --> a: yes\nend");
    expect(JSON.stringify(layoutSequence(doc))).toBe(JSON.stringify(layoutSequence(doc)));
  });

  it("orders declared participants first, then by first appearance", () => {
    const doc = sequence("sequence\nservice z \"Zed\"\nb -> a: one\nz -> b: two");
    const labels = layoutSequence(doc)
      .items.filter((item) => item.kind === "text" && item.role === "participant-label")
      .slice(0, 3)
      .map((item) => (item.kind === "text" ? item.lines.join(" ") : ""));
    expect(labels).toEqual(["Zed", "b", "a"]);
  });

  it("takes labels and shapes from the used model", () => {
    const nodes: Node[] = [
      { id: "db", type: "store", label: "Postgres", attrs: {} },
      { id: "user", type: "person", label: "Customer", attrs: {} },
    ];
    const doc = { ...sequence("sequence\nuse ./m.dg\nuser -> db: read"), uses: ["./m.dg"] };
    const scene = layoutSequence(doc, { nodes });
    expect(shapes(scene, "participant").map((box) => box.shape)).toEqual(["person", "cylinder", "person", "cylinder"]);
  });

  it("spreads lifelines so a long label fits between them", () => {
    const label = "a long message label that needs room";
    const scene = layoutSequence(sequence(`sequence\na -> b: ${label}`));
    const [a, b] = centers(scene);
    expect(b! - a!).toBeGreaterThanOrEqual(measureText(label, 14));
  });

  it("spreads a label across intermediate lifelines", () => {
    const label = "skips the middle one with a long label";
    const scene = layoutSequence(sequence(`sequence\na -> b: x\nb -> c: y\na -> c: ${label}`));
    const [a, , c] = centers(scene);
    expect(c! - a!).toBeGreaterThanOrEqual(measureText(label, 14));
  });

  it("nests inner fragments inside outer ones", () => {
    const scene = layoutSequence(sequence("sequence\nloop outer\n  opt inner\n    a -> b: x\n  end\nend"));
    const [outer, inner] = shapes(scene, "fragment");
    expect(inner!.x).toBeGreaterThan(outer!.x);
    expect(inner!.y).toBeGreaterThan(outer!.y);
    expect(inner!.x + inner!.width).toBeLessThan(outer!.x + outer!.width);
    expect(inner!.y + inner!.height).toBeLessThan(outer!.y + outer!.height);
  });

  it("draws a divider for each extra alt branch", () => {
    const scene = layoutSequence(sequence("sequence\nalt a\n  x -> y: 1\nelse b\n  y -> x: 2\nelse\n  x -> x: 3\nend"));
    expect(scene.items.filter((item) => item.role === "fragment-divider")).toHaveLength(2);
  });

  it("stretches a note over two participants to cover both lifelines", () => {
    const scene = layoutSequence(sequence("sequence\na -> b: x\nb -> c: y\nnote over a, c: shared"));
    const [a, , c] = centers(scene);
    const [note] = shapes(scene, "note");
    expect(note!.x).toBeLessThan(a!);
    expect(note!.x + note!.width).toBeGreaterThan(c!);
  });

  it("keeps every item inside the scene", () => {
    const scene = layoutSequence(sequence('sequence "Title"\na -> a: a self message with a label\nnote over a: note\nalt x\n  a -> b: y\nend'));
    for (const item of scene.items) {
      const bounds = itemBounds(item);
      expect(bounds.minX).toBeGreaterThanOrEqual(0);
      expect(bounds.minY).toBeGreaterThanOrEqual(0);
      expect(bounds.maxX).toBeLessThanOrEqual(scene.width);
      expect(bounds.maxY).toBeLessThanOrEqual(scene.height);
    }
  });
});
