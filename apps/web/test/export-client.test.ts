import { afterEach, describe, expect, it, vi } from "vitest";
import { requestExportFile, requestExportPreview, type PresetExportPayload } from "../src/features/editor/export-client.ts";
import { formatDiagram, importDiagram, mermaidExport } from "../src/shared/api.ts";
import { exportSourceBundle } from "../src/shared/deps.ts";

const FLOW = 'flow "Sample"\nstep a "Start"\nstep b "End"\na -> b "next"\n';

const svgPayload: PresetExportPayload = {
  files: { "diagram.dg": FLOW },
  entry: "diagram.dg",
  preset: "raw",
  format: "svg",
  theme: "light",
  background: true,
  source: false,
  fonts: false,
};

const pngPayload: PresetExportPayload = {
  ...svgPayload,
  format: "png",
};

function forbidFetch() {
  const fetcher = vi.fn(async () => {
    throw new Error("unexpected network call");
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

afterEach(() => vi.unstubAllGlobals());

describe("local preset export client", () => {
  it("computes real local export previews and typed compile failures without calling fetch", async () => {
    const fetcher = forbidFetch();

    const preview = await requestExportPreview(pngPayload);
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.compiled).toBe(true);
      expect(preview.saved).toBe(false);
      expect(preview.preset.id).toBe("raw");
      expect(preview.presetExportImplemented).toBe(true);
      expect(preview.formatRuntimeCapability).toMatchObject({ runtime: "local", format: "png", renderable: true });
      expect(preview.dimensions.diagram.width).toBeGreaterThan(0);
      expect(preview.dimensions.diagram.height).toBeGreaterThan(0);
      expect(preview.dimensions.estimated.width).toBeGreaterThan(0);
      expect(preview.dimensions.estimated.height).toBeGreaterThan(0);
    }

    const failed = await requestExportPreview({ ...pngPayload, files: { "diagram.dg": 'flow "Broken"\nsetp a "Oops"\n' } });
    expect(failed.ok).toBe(false);
    expect(failed.compiled).toBe(false);
    expect(failed.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("bundles only the active entry and reachable imports from a workspace with 100 unrelated files", async () => {
    const fetcher = forbidFetch();
    const workspace = {
      "active.dg": FLOW,
      ...Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`unrelated-${index}.dg`, "flow\n"])),
    };
    const bundle = await exportSourceBundle(workspace, "active.dg");
    expect(Object.keys(bundle.files)).toEqual(["active.dg"]);

    const preview = await requestExportPreview({ ...svgPayload, files: bundle.files, entry: bundle.entry });
    expect(preview.ok).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("generates a real local SVG file blob without calling fetch", async () => {
    const fetcher = forbidFetch();
    const result = await requestExportFile(svgPayload, "diagram.svg");
    expect(result.contentType).toBe("image/svg+xml");
    expect(result.blob.type).toBe("image/svg+xml");
    expect(result.blob.size).toBeGreaterThan(0);
    expect(result.filename).toBe("diagram.svg");
    expect(await result.blob.text()).toContain("<svg");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("propagates already-aborted signals for preview and file generation", async () => {
    const fetcher = forbidFetch();
    const controller = new AbortController();
    controller.abort();

    await expect(requestExportPreview(pngPayload, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    await expect(requestExportFile(svgPayload, "diagram.svg", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("runs local format, import, and mermaid export through the real library without calling fetch", async () => {
    const fetcher = forbidFetch();

    const formatted = await formatDiagram({ "diagram.dg": 'flow "Sample"\nstep a "Start"\nstep b "End"\na->b "next"\n' }, "diagram.dg");
    expect(formatted.text).toContain('step a "Start"');
    expect(formatted.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toHaveLength(0);

    const invalidFormat = await formatDiagram({ "bad.dg": 'flow "Bad"\nsetp a "Oops"\n' }, "bad.dg");
    expect(invalidFormat.text).toBeUndefined();
    expect(invalidFormat.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);

    const imported = await importDiagram("sequenceDiagram\n  Alice->>Bob: Hello\n", "mermaid");
    expect(imported.format).toBe("mermaid");
    expect(imported.kind).toBe("sequence");
    expect(imported.source).toContain("Alice");
    expect(imported.source).toContain("Bob");

    const mermaid = await mermaidExport({ "diagram.dg": FLOW }, "diagram.dg");
    expect(mermaid.ok).toBe(true);
    expect(mermaid.mermaid).toBeTruthy();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
