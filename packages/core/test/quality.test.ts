import { describe, expect, it } from "vitest";
import { compile, layout, qualityReport } from "../src/index.ts";
import { findPreset, qualityPreview, resolvePreset } from "../src/presets.ts";
import type { Scene, ShapeItem, TextItem } from "@dg/layout";

const SIMPLE_FLOW = "flow\na -> b\n";

function emptyScene(width: number, height: number): Scene {
  return { width, height, items: [] };
}

function textAt(x: number, y: number, lines: string[], size = 14, owner?: string): TextItem {
  return { kind: "text", role: "node-label", x, y, lines, size, weight: "regular", anchor: "start", ...(owner ? { owner } : {}) };
}

function nodeShape(x: number, y: number, width: number, height: number): ShapeItem {
  return { kind: "shape", role: "node", shape: "box", x, y, width, height };
}

describe("quality report", () => {
  it("reports a clean simple diagram as ok with a high score", async () => {
    const scene = await layout(compile({ "a.dg": SIMPLE_FLOW }, "a.dg"));
    const report = qualityReport(scene);
    expect(report.ok).toBe(true);
    expect(report.score).toBeGreaterThan(80);
    expect(report.summary.errors).toBe(0);
  });

  it("reports errors for overlapping nodes", () => {
    const scene: Scene = { width: 200, height: 200, items: [nodeShape(10, 10, 80, 50), nodeShape(50, 30, 80, 50)] };
    const report = qualityReport(scene);
    expect(report.findings.some((f) => f.category === "collision" && f.severity === "error")).toBe(true);
    expect(report.ok).toBe(false);
  });

  it("reports clipped labels", () => {
    const scene: Scene = { width: 100, height: 100, items: [textAt(120, 50, ["outside"])] };
    const report = qualityReport(scene);
    expect(report.findings.some((f) => f.category === "clipped-label" && f.severity === "error")).toBe(true);
    expect(report.ok).toBe(false);
  });

  it("reports small text at target placement width", async () => {
    const chain = Array.from({ length: 14 }, (_, index) => `step s${index} "Step number ${index}"`).join("\n");
    const links = Array.from({ length: 13 }, (_, index) => `s${index} -> s${index + 1}`).join("\n");
    const scene = await layout(compile({ "a.dg": `flow\ndirection right\n${chain}\n${links}\n` }, "a.dg"));
    const report = qualityReport(scene);
    expect(report.readability.smallestTextAtPageWidth).toBeLessThan(7);
    expect(report.findings.some((f) => f.category === "font-size")).toBe(true);
  });

  it("reports font size in points at the target width and agrees with the export preview", async () => {
    const scene: Scene = { width: 1248, height: 400, items: [textAt(10, 10, ["label"], 12)] };
    const report = qualityReport(scene, undefined, { target: "docs" });
    expect(report.readability.smallestTextAtPageWidth).toBe(4.5);
    expect(report.findings.some((f) => f.category === "font-size" && f.message.includes("4.5 pt"))).toBe(true);
    const preview = qualityPreview(scene, resolvePreset(findPreset("google-docs")!, "png"));
    expect(preview.warnings.some((warning) => warning.includes("4.5 pt"))).toBe(true);
  });

  it("includes the target height when fitting text size", () => {
    const scene: Scene = { width: 400, height: 1000, items: [textAt(10, 10, ["label"], 12)] };
    const fitted = qualityReport(scene, undefined, { targetWidth: 1000, targetHeight: 500, minFont: 5 });
    expect(fitted.findings.some((f) => f.category === "font-size" && f.message.includes("4.5 pt"))).toBe(true);
    const width = qualityReport(scene, undefined, { targetWidth: 1000, minFont: 5 });
    expect(width.findings.some((f) => f.category === "font-size")).toBe(false);
  });

  it("does not report font size for a scene without text", () => {
    const report = qualityReport(emptyScene(1248, 400), undefined, { target: "docs" });
    expect(report.findings.some((f) => f.category === "font-size")).toBe(false);
    expect(report.readability.smallestTextAtPageWidth).toBe(99);
  });

  it("uses the portrait print content area for the a4 and letter targets", () => {
    expect(qualityReport(emptyScene(10, 10), undefined, { target: "a4" }).target).toEqual({ name: "a4", width: 650, height: 979 });
    expect(qualityReport(emptyScene(10, 10), undefined, { target: "letter" }).target).toEqual({ name: "letter", width: 672, height: 912 });
  });

  it("reports a thin aspect ratio", async () => {
    const scene = await layout(compile({ "a.dg": "flow\ndirection right\n" + Array.from({ length: 20 }, (_, i) => `step s${i} "S${i}"`).join("\n") + "\n" + Array.from({ length: 19 }, (_, i) => `s${i} -> s${i + 1}`).join("\n") + "\n" }, "a.dg"));
    const report = qualityReport(scene);
    expect(report.readability.aspect).toBeGreaterThan(5);
    expect(report.findings.some((f) => f.category === "aspect-ratio")).toBe(true);
  });

  it("reports bad custom contrast", () => {
    const scene = emptyScene(200, 200);
    const report = qualityReport(scene, { background: "#ffffff", text: "#eeeeee" }, { theme: "light" });
    expect(report.findings.some((f) => f.category === "contrast" && f.severity === "error")).toBe(true);
  });

  it("does not report default palettes as low contrast", () => {
    const scene = emptyScene(200, 200);
    const report = qualityReport(scene, undefined, { theme: "both" });
    expect(report.findings.filter((f) => f.category === "contrast")).toHaveLength(0);
  });

  it("adapts to target presets", async () => {
    const scene = await layout(compile({ "a.dg": SIMPLE_FLOW }, "a.dg"));
    const docs = qualityReport(scene, undefined, { target: "docs" });
    const slides = qualityReport(scene, undefined, { target: "slides" });
    expect(docs.target.name).toBe("docs");
    expect(slides.target.name).toBe("slides");
  });

  it("never claims a perfect score for a non-empty diagram", async () => {
    const scene = await layout(compile({ "a.dg": SIMPLE_FLOW }, "a.dg"));
    const report = qualityReport(scene);
    expect(report.score).toBeLessThan(100);
  });

  it("includes location and ids for collisions", () => {
    const scene: Scene = {
      width: 200,
      height: 200,
      items: [nodeShape(10, 10, 80, 50), nodeShape(50, 30, 80, 50)],
      handles: [
        { id: "a", label: "A", x: 10, y: 10, width: 80, height: 50, group: false, pinned: false },
        { id: "b", label: "B", x: 50, y: 30, width: 80, height: 50, group: false, pinned: false },
      ],
    };
    const report = qualityReport(scene);
    const collision = report.findings.find((f) => f.category === "collision" && f.severity === "error");
    expect(collision).toBeDefined();
    expect(collision!.bbox).toBeDefined();
    expect(collision!.bbox!.width).toBeGreaterThan(0);
    expect(collision!.bbox!.height).toBeGreaterThan(0);
    expect(collision!.ids).toContain("a");
    expect(collision!.ids).toContain("b");
  });
});
