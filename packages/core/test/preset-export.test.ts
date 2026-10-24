import { describe, expect, it } from "vitest";
import { readEmbeddedSource } from "@dg/export/source";
import { compile, layout, renderPresetFile } from "../src/index.ts";
import { planPresetExport, presetPlanSvg } from "../src/preset-export.ts";
import { findPreset, resolvePreset } from "../src/presets.ts";

const FILES = { "diagram.dg": 'flow "Preset output"\nstep a "Start"\nstep b "Finish"\na -> b\n' };
const ENTRY = "diagram.dg";

async function prepared() {
  const compiled = compile(FILES, ENTRY);
  if (!compiled.ok) throw new Error("expected valid test diagram");
  return { compiled, scene: await layout(compiled) };
}

function pngSize(bytes: Buffer) {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function jpegSize(bytes: Buffer) {
  for (let offset = 2; offset < bytes.length; ) {
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    const marker = bytes[offset + 1];
    if (marker === 0xc0 || marker === 0xc2) return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker !== undefined && marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
    const size = bytes.readUInt16BE(offset + 2);
    offset += 2 + size;
  }
  throw new Error("JPEG has no supported frame header");
}

describe("shared preset placement and real output", () => {
  it("uses natural canvas for raw, fixed canvases for pages, and centered no-upscale content", async () => {
    const { scene } = await prepared();
    const raw = planPresetExport(scene, resolvePreset(findPreset("raw")!, "svg"));
    expect(raw).toMatchObject({ canvasWidth: scene.width, canvasHeight: scene.height, contentScale: 1, offsetX: 0, offsetY: 0 });

    const page = planPresetExport(scene, resolvePreset(findPreset("a4-portrait")!, "svg"));
    expect([page.canvasWidth, page.canvasHeight]).toEqual([794, 1123]);
    expect(page.contentScale).toBe(1);
    expect(page.offsetX).toBeGreaterThan(72);
    expect(page.offsetY).toBeGreaterThan(72);

    const width = planPresetExport(scene, resolvePreset(findPreset("google-docs")!, "png"));
    expect(width.canvasWidth).toBe(624);
    expect(width.canvasHeight).toBe(scene.height);
    expect(width.contentScale).toBe(1);
  });

  it("renders actual SVG canvas, transform, theme, background, source and font choices", async () => {
    const { compiled, scene } = await prepared();
    const settings = resolvePreset(findPreset("a4-portrait")!, "svg", { theme: "dark", source: true, fonts: true });
    const plan = planPresetExport(scene, settings);
    const file = await renderPresetFile(compiled, scene, settings, plan);
    const svg = file.bytes.toString("utf8");
    expect(svg).toContain('width="794" height="1123" viewBox="0 0 794 1123"');
    expect(svg).toContain(`translate(${plan.offsetX} ${plan.offsetY}) scale(${plan.contentScale})`);
    expect(svg).toContain("@font-face");
    expect(svg).toContain('<rect class="bg"');
    expect(svg).toContain("#0d1117");
    expect(readEmbeddedSource(file.bytes)).toEqual({ entry: ENTRY, files: FILES });

    const withoutOptions = resolvePreset(findPreset("raw")!, "svg", { source: false, fonts: false, theme: "light", background: true });
    const plain = await renderPresetFile(compiled, scene, withoutOptions, planPresetExport(scene, withoutOptions));
    expect(plain.bytes.toString("utf8")).toContain('<rect class="bg"');
    expect(plain.bytes.toString("utf8")).not.toContain("@font-face");
    expect(() => readEmbeddedSource(plain.bytes)).toThrow(/no dg source/);

    const transparentSettings = resolvePreset(findPreset("raw")!, "svg", { source: false, fonts: false, background: false });
    const transparent = await renderPresetFile(compiled, scene, transparentSettings, planPresetExport(scene, transparentSettings));
    expect(transparent.bytes.toString("utf8")).not.toContain('<rect class="bg"');
  });

  it("rasterizes the planned whole canvas and embeds source only in PNG", async () => {
    const { compiled, scene } = await prepared();
    for (const source of [true, false]) {
      const settings = resolvePreset(findPreset("slides-16-9")!, "png", { source, theme: "light", background: false });
      const plan = planPresetExport(scene, settings);
      const file = await renderPresetFile(compiled, scene, settings, plan);
      expect(pngSize(file.bytes)).toEqual({ width: plan.outputWidth, height: plan.outputHeight });
      if (source) expect(readEmbeddedSource(file.bytes)).toEqual({ entry: ENTRY, files: FILES });
      else expect(() => readEmbeddedSource(file.bytes)).toThrow(/no dg source/);
      expect(file.warnings).toContain("Placement is deterministic; no legibility or host-insertion guarantee is implied");
    }

    const rawSettings = resolvePreset(findPreset("raw")!, "png", { source: false });
    const fractionalScene = { ...scene, width: scene.width + 0.003, height: scene.height + 0.003 };
    const fractionalPlan = planPresetExport(fractionalScene, rawSettings);
    const fractional = await renderPresetFile(compiled, fractionalScene, rawSettings, fractionalPlan);
    expect(pngSize(fractional.bytes)).toEqual({ width: fractionalPlan.outputWidth, height: fractionalPlan.outputHeight });
  });

  it("writes JPEG dimensions and makes source/transparency limitations explicit", async () => {
    const { compiled, scene } = await prepared();
    const settings = resolvePreset(findPreset("raw")!, "jpeg", { source: true, background: false, fonts: true });
    const plan = planPresetExport(scene, settings);
    const file = await renderPresetFile(compiled, scene, settings, plan);
    expect([...file.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(jpegSize(file.bytes)).toEqual({ width: plan.outputWidth, height: plan.outputHeight });
    expect(file.warnings.join(" ")).toMatch(/cannot preserve editable dg source/);
    expect(file.warnings.join(" ")).toMatch(/cannot preserve transparency/);
    expect(() => readEmbeddedSource(file.bytes)).toThrow(/no dg source/);
  });

  it("keeps PDF page dimensions, margins and source attachments on the planned page", async () => {
    const { compiled, scene } = await prepared();
    const settings = resolvePreset(findPreset("a4-portrait")!, "pdf");
    const plan = planPresetExport(scene, settings);
    const file = await renderPresetFile(compiled, scene, settings, plan);
    const pdf = file.bytes.toString("latin1");
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf).toContain("/MediaBox [0 0 595.5 842.25]");
    expect(pdf).toContain("/EmbeddedFile");
    expect(pdf).toContain("(diagram.dg)");
    expect(file.warnings.join(" ")).toMatch(/fonts option is not applicable to PDF/);

    const withoutSource = resolvePreset(findPreset("a4-portrait")!, "pdf", { source: false, fonts: false });
    const sourceFree = await renderPresetFile(compiled, scene, withoutSource, planPresetExport(scene, withoutSource));
    expect(sourceFree.bytes.toString("latin1")).not.toContain("/EmbeddedFile");
  });

  it("caps the entire ceil-rounded raster canvas while vectors remain uncapped", async () => {
    const { scene } = await prepared();
    const huge = { ...scene, width: 4097, height: 4097 };
    const settings = resolvePreset(findPreset("raw")!, "png");
    const local = planPresetExport(huge, settings, "local");
    const cloud = planPresetExport(huge, settings, "cloud");
    expect(local.outputWidth).toBeLessThanOrEqual(8192);
    expect(local.outputHeight).toBeLessThanOrEqual(8192);
    expect(local.outputWidth * local.outputHeight).toBeLessThanOrEqual(25_000_000);
    expect(cloud.outputWidth).toBeLessThanOrEqual(8192);
    expect(cloud.outputWidth * cloud.outputHeight).toBeLessThanOrEqual(4_000_000);
    expect(local.downscaled).toBe(true);
    expect(cloud.downscaled).toBe(true);
    expect(local.warnings.join(" ")).toContain("local raster safety limit");
    expect(cloud.warnings.join(" ")).toContain("cloud raster limit");

    const vector = planPresetExport(huge, resolvePreset(findPreset("raw")!, "svg"), "cloud");
    expect(vector).toMatchObject({ scale: 1, downscaled: false, outputWidth: 4097, outputHeight: 4097 });
    expect(() => planPresetExport({ ...scene, width: Number.NaN }, settings)).toThrow(/dimensions/);
    expect(() => planPresetExport({ ...scene, width: 0 }, settings)).toThrow(/dimensions/);
  });
});
