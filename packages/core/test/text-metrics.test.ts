import { describe, expect, it } from "vitest";
import type { Scene, TextItem } from "@dg/layout";
import { placementScale, smallestTextPoints } from "../src/text-metrics.ts";

function textItem(size: number, role: TextItem["role"] = "node-label"): TextItem {
  return { kind: "text", role, x: 0, y: 0, lines: ["label"], size, weight: "regular", anchor: "start" };
}

function sceneWith(width: number, height: number, items: TextItem[]): Scene {
  return { width, height, items };
}

describe("text placement metrics", () => {
  it("converts 12 CSS px at 1:1 placement to 9 pt", () => {
    expect(smallestTextPoints(sceneWith(600, 400, [textItem(12)]), { width: 600 })).toBe(9);
  });

  it("halves the measured size when the scene is placed at half width", () => {
    expect(smallestTextPoints(sceneWith(1200, 400, [textItem(12)]), { width: 600 })).toBe(4.5);
  });

  it("applies an explicit target height as a second constraint", () => {
    const tall = sceneWith(400, 1000, [textItem(12)]);
    expect(smallestTextPoints(tall, { width: 1000, height: 500 })).toBe(4.5);
    expect(smallestTextPoints(tall, { width: 1000 })).toBe(9);
  });

  it("never upscales a scene smaller than the placement box", () => {
    const small = sceneWith(100, 100, [textItem(12)]);
    expect(placementScale(small, { width: 1000, height: 1000 })).toBe(1);
    expect(smallestTextPoints(small, { width: 1000, height: 1000 })).toBe(9);
  });

  it("measures the smallest non-title text", () => {
    const scene = sceneWith(600, 400, [textItem(40, "title"), textItem(20), textItem(12)]);
    expect(smallestTextPoints(scene, { width: 600 })).toBe(9);
  });

  it("returns undefined when there is no measurable text", () => {
    expect(smallestTextPoints(sceneWith(100, 100, []), { width: 50 })).toBeUndefined();
    expect(smallestTextPoints(sceneWith(100, 100, [textItem(12, "title")]), { width: 50 })).toBeUndefined();
  });
});
