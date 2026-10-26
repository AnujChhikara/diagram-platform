import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http.ts";
import { parseClientScene } from "../src/client-scene.ts";

describe("parseClientScene", () => {
  it("accepts a valid scene", () => {
    const result = parseClientScene({
      width: 100,
      height: 80,
      title: "Diagram",
      items: [
        { kind: "shape", shape: "box", x: 0, y: 0, width: 10, height: 10, role: "node" },
        { kind: "text", x: 1, y: 2, lines: ["hello"], size: 12, weight: "regular", anchor: "start", role: "node-label" },
        { kind: "line", points: [{ x: 0, y: 0 }, { x: 5, y: 5 }], style: "sync", role: "edge", ends: { end: "arrow" }, curve: true },
        { kind: "band", role: "bar", x0: 0, y0: 0, x1: 4, y1: 4, thickness: 2, tone: 1 },
        { kind: "path", role: "icon", x: 0, y: 0, width: 4, height: 4, path: "M0 0 L4 4", tone: 1, opacity: 0.5 },
      ],
      offset: { x: 1, y: 2 },
      handles: [{ id: "h1", label: "Handle", x: 0, y: 0, width: 1, height: 1, group: false, pinned: true, descendants: ["a"], frameHeight: 3 }],
    });
    expect(result.items).toHaveLength(5);
    expect(result.handles).toHaveLength(1);
  });

  it("rejects unknown top-level keys", () => {
    expect(() => parseClientScene({ width: 1, height: 1, items: [], extra: true })).toThrow(HttpError);
  });

  it("rejects unknown item keys", () => {
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "shape", shape: "box", x: 0, y: 0, width: 1, height: 1, role: "node", foo: 1 }] })).toThrow(HttpError);
  });

  it("rejects unsupported enums", () => {
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "shape", shape: "triangle", x: 0, y: 0, width: 1, height: 1, role: "node" }] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "text", x: 0, y: 0, lines: [], size: 1, weight: "bold", anchor: "start", role: "node" }] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "line", points: [{ x: 0, y: 0 }], style: "nope", role: "edge" }] })).toThrow(HttpError);
  });

  it("rejects unsafe class and path strings", () => {
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "shape", shape: "box", x: 0, y: 0, width: 1, height: 1, role: "node", variant: "bad class" }] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "path", role: "icon", x: 0, y: 0, width: 1, height: 1, path: "<script>", tone: 1 }] })).toThrow(HttpError);
  });

  it("rejects non-finite and extreme geometry", () => {
    expect(() => parseClientScene({ width: Infinity, height: 1, items: [] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "shape", shape: "box", x: 0, y: 0, width: NaN, height: 1, role: "node" }] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "shape", shape: "box", x: 1e9, y: 0, width: 1, height: 1, role: "node" }] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "shape", shape: "box", x: 0, y: 0, width: -1, height: 1, role: "node" }] })).toThrow(HttpError);
  });

  it("rejects cycles", () => {
    const value: any = { width: 1, height: 1, items: [] };
    value.self = value;
    expect(() => parseClientScene(value)).toThrow(HttpError);
  });

  it("rejects too many items", () => {
    const items = Array.from({ length: 5001 }, () => ({ kind: "shape", shape: "box", x: 0, y: 0, width: 1, height: 1, role: "node" }));
    expect(() => parseClientScene({ width: 1, height: 1, items })).toThrow(HttpError);
  });

  it("rejects too many points", () => {
    const points = Array.from({ length: 10001 }, () => ({ x: 0, y: 0 }));
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "line", points, style: "sync", role: "edge" }] })).toThrow(HttpError);
  });

  it("rejects too many handles", () => {
    const handles = Array.from({ length: 1001 }, (_, i) => ({ id: `h${i}`, label: "h", x: 0, y: 0, width: 1, height: 1, group: false, pinned: false }));
    expect(() => parseClientScene({ width: 1, height: 1, items: [], handles })).toThrow(HttpError);
  });

  it("rejects oversized input", () => {
    const huge = "a".repeat(1_100_000);
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "text", x: 0, y: 0, lines: [huge], size: 1, weight: "regular", anchor: "start", role: "node" }] })).toThrow(HttpError);
  });

  it("rejects top-level non-object", () => {
    expect(() => parseClientScene(null)).toThrow(HttpError);
    expect(() => parseClientScene(42)).toThrow(HttpError);
    expect(() => parseClientScene("x")).toThrow(HttpError);
  });

  it("rejects invalid scene dimensions", () => {
    expect(() => parseClientScene({ width: 0, height: 1, items: [] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 1, height: 0, items: [] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: -1, height: 1, items: [] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 50001, height: 1, items: [] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 1, height: 50001, items: [] })).toThrow(HttpError);
  });

  it("rejects opacity outside 0..1", () => {
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "path", role: "icon", x: 0, y: 0, width: 1, height: 1, path: "M0 0 L4 4", tone: 1, opacity: 1.5 }] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "path", role: "icon", x: 0, y: 0, width: 1, height: 1, path: "M0 0 L4 4", tone: 1, opacity: -0.1 }] })).toThrow(HttpError);
  });

  it("rejects non-integer tone", () => {
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "shape", shape: "box", x: 0, y: 0, width: 1, height: 1, role: "node", tone: 1.5 }] })).toThrow(HttpError);
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "band", role: "bar", x0: 0, y0: 0, x1: 1, y1: 1, thickness: 1, tone: 2.5 }] })).toThrow(HttpError);
  });

  it("rejects too many text lines", () => {
    const lines = Array.from({ length: 5001 }, () => "x");
    expect(() => parseClientScene({ width: 1, height: 1, items: [{ kind: "text", x: 0, y: 0, lines, size: 1, weight: "regular", anchor: "start", role: "node-label" }] })).toThrow(HttpError);
  });

  it("rejects too many descendants", () => {
    const descendants = Array.from({ length: 1001 }, (_, i) => `d${i}`);
    expect(() => parseClientScene({ width: 1, height: 1, items: [], handles: [{ id: "h", label: "h", x: 0, y: 0, width: 1, height: 1, group: false, pinned: false, descendants }] })).toThrow(HttpError);
  });
});