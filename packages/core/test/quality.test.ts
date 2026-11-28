import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { compile, layout, qualityReport } from "../src/index.ts";
import { findPreset, qualityPreview, resolvePreset } from "../src/presets.ts";
import type { Scene, ShapeItem, TextItem } from "@dg/layout";

function readExample(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url)), "utf8");
}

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

  it("attributes the smallest text to its owner while excluding titles and keeping the global bbox", () => {
    const scene: Scene = {
      width: 1248,
      height: 400,
      items: [
        { ...textAt(10, 10, ["small title"], 1), role: "title" },
        textAt(40, 50, ["Shorten this label"], 12, "payment-service"),
      ],
    };
    const report = qualityReport(scene, undefined, { target: "docs" });
    const finding = report.findings.find((item) => item.category === "font-size");

    expect(report.readability.smallestTextAtPageWidth).toBe(4.5);
    expect(finding).toMatchObject({
      severity: "warning",
      bbox: { x: 0, y: 0, width: 1248, height: 400 },
      ids: ["payment-service"],
    });
    expect(finding?.message).toContain("4.5 pt");
    expect(finding?.message).toContain('role "node-label" sample "Shorten this label"');
  });

  it("reports an ownerless ER-like minimum with a role and sample but no fabricated ID", () => {
    const scene: Scene = { width: 1248, height: 400, items: [{ ...textAt(40, 50, ["PK"], 12), role: "record-key" }] };
    const finding = qualityReport(scene).findings.find((item) => item.category === "font-size");

    expect(finding?.message).toContain('role "record-key" sample "PK"');
    expect(finding).not.toHaveProperty("ids");
  });

  it("bounds and deterministically orders tied minimum evidence and owner IDs", () => {
    const items = Array.from({ length: 8 }, (_, index) => ({
      ...textAt(
        100 + index * 1200,
        100 + index * 80,
        [index === 0 ? "A very long label ".repeat(8) : `sample-${String(index).padStart(2, "0")}`],
        8,
        `id-${String(index).padStart(2, "0")}`,
      ),
      role: "node-label" as const,
    }));
    const scene: Scene = { width: 10000, height: 1000, items };
    const report = qualityReport(scene);
    const reorderedReport = qualityReport({ ...scene, items: [...items].reverse() });
    const finding = report.findings.find((item) => item.category === "font-size");
    const reorderedFinding = reorderedReport.findings.find((item) => item.category === "font-size");

    expect(finding?.severity).toBe("error");
    expect(finding?.message).toContain("0.4 pt");
    expect(finding?.message).toContain('role "node-label"');
    expect(finding?.message).toContain('sample "sample-02"');
    expect(finding?.message).not.toContain('sample "sample-03"');
    expect(finding?.message).toContain("5 more examples omitted");
    expect(finding?.message).toContain("…");
    expect(finding?.message.length).toBeLessThan(600);
    expect(finding?.ids).toEqual(["id-00", "id-01", "id-02", "id-03", "id-04"]);
    expect(reorderedFinding?.message).toBe(finding?.message);
    expect(reorderedFinding?.ids).toEqual(finding?.ids);
    expect(reorderedReport.score).toBe(report.score);
    expect(reorderedReport.summary).toEqual(report.summary);
  });

  it("does not mutate the scene while producing font-size evidence", () => {
    const scene: Scene = {
      width: 1248,
      height: 400,
      items: [textAt(40, 50, ["leave this label alone"], 12, "unchanged")],
      handles: [{ id: "unchanged", label: "Unchanged", x: 20, y: 20, width: 100, height: 60, group: false, pinned: false }],
    };
    const before = JSON.stringify(scene);

    qualityReport(scene);

    expect(JSON.stringify(scene)).toBe(before);
  });

  it("includes the target height when fitting text size", () => {
    const scene: Scene = { width: 400, height: 1000, items: [textAt(10, 10, ["label"], 12)] };
    const fitted = qualityReport(scene, undefined, { targetWidth: 1000, targetHeight: 500, minFont: 5 });
    expect(fitted.findings.some((f) => f.category === "font-size" && f.message.includes("4.5 pt"))).toBe(true);
    const width = qualityReport(scene, undefined, { targetWidth: 1000, minFont: 5 });
    expect(width.findings.some((f) => f.category === "font-size")).toBe(false);
  });

  it("does not report font size for scenes without non-title text", () => {
    const report = qualityReport(emptyScene(1248, 400), undefined, { target: "docs" });
    const titleOnly = qualityReport({ width: 1248, height: 400, items: [{ ...textAt(10, 10, ["title"], 1), role: "title" }] });
    expect(report.findings.some((f) => f.category === "font-size")).toBe(false);
    expect(report.readability.smallestTextAtPageWidth).toBe(99);
    expect(titleOnly.findings.some((f) => f.category === "font-size")).toBe(false);
    expect(titleOnly.readability.smallestTextAtPageWidth).toBe(99);
  });

  it("uses the portrait print content area for the a4 and letter targets", () => {
    expect(qualityReport(emptyScene(10, 10), undefined, { target: "a4" }).target).toEqual({ name: "a4", width: 650, height: 979 });
    expect(qualityReport(emptyScene(10, 10), undefined, { target: "letter" }).target).toEqual({ name: "letter", width: 672, height: 912 });
  });

  it("uses natural scene dimensions for the raw target without page-fitting advice", () => {
    const scene = emptyScene(4144, 112);
    const report = qualityReport(scene, undefined, { target: "raw" });

    expect(report.target).toEqual({ name: "raw", width: scene.width, height: scene.height });
    expect(report.findings.some((finding) => finding.category === "page-fitting")).toBe(false);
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

  it("still reports a genuine label-overlaps-node for a foreign label", () => {
    // A node-label whose centre is NOT inside the box it overlaps — genuine foreign overlap
    const scene: Scene = {
      width: 300,
      height: 200,
      items: [
        nodeShape(100, 50, 100, 60),
        // label centred at (50, 70) — inside the left margin, NOT inside the node box — but its
        // text width extends into the node box, so there IS an area overlap > TEXT_OVERLAP_AREA.
        // Using a very long label so it physically overlaps the node.
        { kind: "text", role: "node-label", x: 10, y: 80, lines: ["A very long foreign label text"], size: 14, weight: "regular", anchor: "start" },
      ],
    };
    const report = qualityReport(scene);
    expect(report.findings.some((f) => f.category === "collision" && /overlaps a node/.test(f.message))).toBe(true);
  });
});

describe("quality: no false node-overlap findings for clean example diagrams", () => {
  it("place-order.dg (sequence with participants) has zero 'overlaps a node' findings", async () => {
    const files = {
      "place-order.dg": readExample("place-order.dg"),
      "system.dg": readExample("system.dg"),
    };
    const compiled = compile(files, "place-order.dg");
    const scene = await layout(compiled);
    const report = qualityReport(scene, compiled.doc.colors);
    const overlaps = report.findings.filter((f) => /overlaps a node/.test(f.message));
    expect(overlaps).toEqual([]);
  });

  it("payment-flow.dg (sequence with participants) has zero 'overlaps a node' findings", async () => {
    const files = { "payment-flow.dg": readExample("payment-flow.dg") };
    const compiled = compile(files, "payment-flow.dg");
    const scene = await layout(compiled);
    const report = qualityReport(scene, compiled.doc.colors);
    const overlaps = report.findings.filter((f) => /overlaps a node/.test(f.message));
    expect(overlaps).toEqual([]);
  });

  it("shop-c4.dg (C4 diagram with c4-text labels) has zero 'overlaps a node' findings", async () => {
    const files = { "shop-c4.dg": readExample("shop-c4.dg") };
    const compiled = compile(files, "shop-c4.dg");
    const scene = await layout(compiled);
    const report = qualityReport(scene, compiled.doc.colors);
    const overlaps = report.findings.filter((f) => /overlaps a node/.test(f.message));
    expect(overlaps).toEqual([]);
  });
});
