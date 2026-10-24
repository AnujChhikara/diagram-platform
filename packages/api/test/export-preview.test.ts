import { beforeEach, describe, expect, it, vi } from "vitest";
import { compile, layout, listPresets } from "@dg/core/portable";
import { ExportPreviewLimitError, previewExport, readExportPreviewRequest } from "../src/index.ts";

vi.mock("@dg/core/portable", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dg/core/portable")>();
  return { ...actual, layout: vi.fn(actual.layout) };
});

const simple = { files: { "diagram.dg": "flow\nstep a \"A\"\nstep b \"B\"\na -> b\n" }, entry: "diagram.dg" };

function importedBundle(declared: number, shown = declared, entryNodes = 0) {
  const names = Array.from({ length: declared }, (_, index) => `n${index}`);
  const entry = Array.from({ length: entryNodes }, (_, index) => `\nservice e${index} "E${index}"`).join("");
  return {
    files: {
      "model.dg": `model Large\n${names.map((name) => `service ${name} "${name}"`).join("\n")}\n`,
      "view.dg": `architecture "View"\nuse ./model.dg${entry}\nshow ${names.slice(0, shown).join(", ")}\n`,
    },
    entry: "view.dg",
  };
}

describe("export preview request contract", () => {
  it("recognizes every shipped preset and every format it supports", () => {
    for (const preset of listPresets()) {
      expect(() => readExportPreviewRequest({ ...simple, preset: preset.id, format: preset.formats[0] })).not.toThrow();
      for (const format of preset.formats) {
        expect(readExportPreviewRequest({ ...simple, preset: preset.id, format }).preset.id).toBe(preset.id);
      }
    }
  });

  it.each([
    [{ ...simple, preset: "missing", format: "svg" }, /unknown preset/],
    [{ ...simple, preset: 2, format: "svg" }, /preset must/],
    [{ ...simple, preset: "raw", format: "2" }, /format must/],
    [{ ...simple, preset: "raw", format: "gif" }, /format must/],
    [{ ...simple, preset: "google-docs", format: "svg" }, /not supported/],
    [{ ...simple, preset: "raw", format: "png", scale: 2 }, /unknown field scale/],
    [{ ...simple, preset: "raw", format: "png", margins: {} }, /unknown field margins/],
    [{ ...simple, preset: "raw", format: "png", theme: 1 }, /unknown theme/],
    [{ ...simple, preset: "raw", format: "png", background: "false" }, /background must/],
    [{ ...simple, preset: "raw", format: "png", source: 0 }, /source must/],
    [{ ...simple, preset: "raw", format: "png", fonts: null }, /fonts must/],
  ])("rejects malformed input %#", (body, message) => {
    expect(() => readExportPreviewRequest(body)).toThrow(message as RegExp);
  });
});

describe("bounded export estimates", () => {
  it("returns finite dimensions and placement without echoing source or files", async () => {
    const secret = "PRIVATE-DIAGRAM-SOURCE-42";
    const input = { files: { "diagram.dg": `flow\n# ${secret}\nstep a \"A\"\n` }, entry: "diagram.dg", preset: "google-docs", format: "png" };
    const result = await previewExport(input, "local");
    expect(result).toMatchObject({ ok: true, compiled: true, saved: false, presetExportImplemented: true, preset: { id: "google-docs" }, formatRuntimeCapability: { runtime: "local", scope: "generic-format-rendering", renderable: true } });
    if (!result.ok) throw new Error("expected compiled preview");
    expect([result.dimensions.diagram.width, result.dimensions.diagram.height, result.dimensions.estimated.width, result.dimensions.estimated.height].every(Number.isFinite)).toBe(true);
    expect(result.placement).toMatchObject({ targetWidth: 624, contentWidth: 624 });
    const json = JSON.stringify(result);
    expect(json).not.toContain(secret);
    expect(json).not.toContain("diagram.dg");
    expect(json).not.toContain('"files"');
    expect(json).not.toContain("<svg");
  });

  it("returns diagnostics for invalid source, without layout or source content", async () => {
    const result = await previewExport({ ...simple, preset: "raw", format: "svg", files: { "diagram.dg": "not-a-kind" } }, "local");
    expect(result).toMatchObject({ ok: false, compiled: false, saved: false, diagnostics: expect.any(Array) });
    expect(JSON.stringify(result)).not.toContain("not-a-kind");
  });

  it("preserves real font warnings and quality errors while keeping compilation distinct", async () => {
    const chain = Array.from({ length: 14 }, (_, index) => `step s${index} \"Step number ${index}\"`).join("\n");
    const links = Array.from({ length: 13 }, (_, index) => `s${index} -> s${index + 1}`).join("\n");
    const font = await previewExport({ files: { "font.dg": `flow\ndirection right\n${chain}\n${links}\n` }, entry: "font.dg", preset: "google-docs", format: "png" }, "local");
    expect(font.ok && font.qualityReport.findings.some((finding) => finding.category === "font-size")).toBe(true);

    const overlap = await previewExport({ files: { "overlap.dg": "flow\nstep a \"A\"\nstep b \"B\"\n@layout\npin a 200 100\npin b 200 100\n" }, entry: "overlap.dg", preset: "raw", format: "svg" }, "local");
    expect(overlap.ok).toBe(true);
    if (overlap.ok) {
      expect(overlap.compiled).toBe(true);
      expect(overlap.qualityReport.summary.errors).toBeGreaterThan(0);
      expect(overlap.qualityReport.ok).toBe(false);
    }
  });

  it("measures raw placement at natural dimensions instead of suggesting Docs page fitting", async () => {
    const chain = Array.from({ length: 16 }, (_, index) => `step s${index} "Step ${index}"`).join("\n");
    const links = Array.from({ length: 15 }, (_, index) => `s${index} -> s${index + 1}`).join("\n");
    const result = await previewExport({
      files: { "wide.dg": `flow\ndirection right\n${chain}\n${links}\n` },
      entry: "wide.dg",
      preset: "raw",
      format: "svg",
    }, "local");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dimensions.diagram.width).toBeGreaterThan(624);
    expect(result.placement).not.toHaveProperty("targetWidth");
    expect(result.qualityReport.target).toEqual({ name: "raw", width: result.dimensions.diagram.width, height: result.dimensions.diagram.height });
    expect(result.qualityReport.findings.some((finding) => finding.category === "page-fitting")).toBe(false);
  });

  it("bounds complexity before running the quality evaluator", async () => {
    const nodes = Array.from({ length: 501 }, (_, index) => `step n${index} \"Node ${index}\"`).join("\n");
    await expect(previewExport({ files: { "large.dg": `flow\n${nodes}\n` }, entry: "large.dg", preset: "raw", format: "svg" }, "local"))
      .rejects.toBeInstanceOf(ExportPreviewLimitError);
  });

  it("distinguishes generic format rendering from preset-aware export", async () => {
    const input = { ...simple, preset: "a4-portrait", format: "pdf" };
    const [local, cloud] = await Promise.all([previewExport(input, "local"), previewExport(input, "cloud")]);
    expect(Object.keys(local).sort()).toEqual(Object.keys(cloud).sort());
    expect(local).toMatchObject({ presetExportImplemented: true, formatRuntimeCapability: { runtime: "local", format: "pdf", scope: "generic-format-rendering", renderable: true } });
    expect(cloud).toMatchObject({ presetExportImplemented: false, formatRuntimeCapability: { runtime: "cloud", format: "pdf", scope: "generic-format-rendering", renderable: false, httpStatus: 501 } });

    const printRaster = await previewExport({ ...simple, preset: "a4-portrait", format: "png" }, "cloud");
    expect(printRaster.formatRuntimeCapability).toMatchObject({ runtime: "cloud", format: "png", renderable: true });
    expect(printRaster.presetExportImplemented).toBe(false);
    expect(printRaster.ok && printRaster.exportPreview.warnings.join(" ")).toContain("disabled by the preset cloudRaster policy");
    const vector = await previewExport({ ...simple, preset: "a4-portrait", format: "svg" }, "cloud");
    expect(vector.formatRuntimeCapability.renderable).toBe(true);
    expect(vector.presetExportImplemented).toBe(true);
    expect(vector.estimateScope).toBe("vector");
    const cloudJpeg = await previewExport({ ...simple, preset: "raw", format: "jpeg" }, "cloud");
    expect(cloudJpeg.presetExportImplemented).toBe(true);
  });
});

describe("imported source bundle node bound", () => {
  beforeEach(() => {
    vi.mocked(layout).mockClear();
  });

  it("fixtures are valid, with every declaration coming through an import", () => {
    const compiled = compile(importedBundle(501).files, "view.dg");
    expect(compiled.ok).toBe(true);
    expect(compiled.doc.nodes).toHaveLength(0);
    expect(compiled.used.nodes).toHaveLength(501);
  });

  it.each(["local", "cloud"] as const)("rejects a valid 501-declaration import bundle before layout on %s", async (runtime) => {
    const body = { ...importedBundle(501), preset: "raw", format: "svg" };
    await expect(previewExport(body, runtime)).rejects.toBeInstanceOf(ExportPreviewLimitError);
    await expect(previewExport(body, runtime)).rejects.toThrow(/500 declared nodes/);
    expect(vi.mocked(layout)).not.toHaveBeenCalled();
  });

  it("counts declarations the view does not show, so a small view cannot bypass the bound", async () => {
    const body = { ...importedBundle(501, 3), preset: "raw", format: "svg" };
    await expect(previewExport(body, "local")).rejects.toBeInstanceOf(ExportPreviewLimitError);
    expect(vi.mocked(layout)).not.toHaveBeenCalled();
  });

  it("counts entry declarations together with imported ones", async () => {
    const body = { ...importedBundle(500, 500, 1), preset: "raw", format: "svg" };
    await expect(previewExport(body, "local")).rejects.toBeInstanceOf(ExportPreviewLimitError);
    expect(vi.mocked(layout)).not.toHaveBeenCalled();
  });

  it.each(["local", "cloud"] as const)("still previews an exact 500-declaration import bundle on %s", async (runtime) => {
    const result = await previewExport({ ...importedBundle(500), preset: "raw", format: "svg" }, runtime);
    expect(result).toMatchObject({ ok: true, compiled: true, saved: false });
    expect(vi.mocked(layout)).toHaveBeenCalledTimes(1);
  });

  it("still previews a small valid import bundle", async () => {
    const result = await previewExport({ ...importedBundle(3), preset: "raw", format: "svg" }, "local");
    expect(result).toMatchObject({ ok: true, compiled: true, saved: false });
  });
});
