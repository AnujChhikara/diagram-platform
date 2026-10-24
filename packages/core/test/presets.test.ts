import { describe, expect, it } from "vitest";
import { compile, layout } from "../src/index.ts";
import {
  CLOUD_MAX_RASTER_PIXELS,
  CLOUD_MAX_RASTER_SIDE,
  effectiveScale,
  findPreset,
  isFormatSupported,
  listPresets,
  qualityPreview,
  rasterBudgetScale,
  resolvePreset,
} from "../src/presets.ts";

const FIXTURE = "flow\nstep a \"Authenticate\"\nstep b \"Authorise\"\nstep c \"Serve\"\na -> b\nb -> c\n";

async function scene() {
  return await layout(compile({ "x.dg": FIXTURE }, "x.dg"));
}

const REQUIRED_PRESETS = [
  "a4-portrait",
  "a4-landscape",
  "letter-portrait",
  "letter-landscape",
  "google-docs",
  "slides-16-9",
  "confluence-narrow",
  "confluence-full",
  "notion-narrow",
  "notion-full",
  "github-readme-light",
  "github-readme-dark",
];

describe("preset inventory", () => {
  it("lists every required destination-aware preset", () => {
    const ids = listPresets().map((preset) => preset.id);
    for (const id of REQUIRED_PRESETS) expect(ids).toContain(id);
  });

  it("finds presets by id", () => {
    expect(findPreset("google-docs")?.destination).toBe("Google Docs");
    expect(findPreset("github-readme-dark")?.defaultTheme).toBe("dark");
    expect(findPreset("missing")).toBeUndefined();
  });

  it("reports supported formats", () => {
    expect(isFormatSupported(findPreset("google-docs")!, "png")).toBe(true);
    expect(isFormatSupported(findPreset("google-docs")!, "svg")).toBe(false);
    expect(isFormatSupported(findPreset("github-readme-light")!, "svg")).toBe(true);
  });
});

describe("preset resolution", () => {
  it("resolves a print preset with opaque background", () => {
    const preset = findPreset("a4-portrait")!;
    const settings = resolvePreset(preset, "pdf");
    expect(settings.theme).toBe("light");
    expect(settings.background).toBe(true);
    expect(settings.margins).toEqual({ top: 72, right: 72, bottom: 72, left: 72 });
  });

  it("resolves a GitHub preset with transparent background", () => {
    const preset = findPreset("github-readme-dark")!;
    const settings = resolvePreset(preset, "svg");
    expect(settings.theme).toBe("dark");
    expect(settings.background).toBe(false);
  });

  it("rejects transparent background when unsupported", () => {
    const preset = findPreset("google-docs")!;
    expect(() => resolvePreset(preset, "png", { background: false })).toThrow(/does not support transparent/);
  });

  it("overrides margins uniformly", () => {
    const preset = findPreset("a4-portrait")!;
    const settings = resolvePreset(preset, "pdf", { margins: { top: 10, left: 10 } });
    expect(settings.margins).toEqual({ top: 10, right: 72, bottom: 72, left: 10 });
  });
});

describe("effective scale", () => {
  it("fits a wide diagram to the Google Docs page width", async () => {
    const s = { ...(await scene()), width: 1248, height: 400 };
    const preset = findPreset("google-docs")!;
    const scale = effectiveScale(s, resolvePreset(preset, "png"));
    expect(s.width * scale).toBeCloseTo(624 * 3, 0);
  });

  it("scales small diagrams by the preset density", async () => {
    const s = await scene();
    const preset = findPreset("google-docs")!;
    const scale = effectiveScale(s, resolvePreset(preset, "png"));
    expect(scale).toBe(preset.density);
  });

  it("honours an explicit user scale", async () => {
    const s = await scene();
    const preset = findPreset("slides-16-9")!;
    const scale = effectiveScale(s, resolvePreset(preset, "png", { scale: 4 }));
    expect(scale).toBe(4);
  });

  it("caps at the preset maxScale", async () => {
    const s = await scene();
    const preset = findPreset("slides-16-9")!;
    const scale = effectiveScale(s, resolvePreset(preset, "png", { scale: 10 }));
    expect(scale).toBe(preset.maxScale);
  });
});

describe("raster budget and quality preview", () => {
  it("returns the requested scale when it fits the cloud budget", () => {
    expect(rasterBudgetScale(100, 100, 2)).toBe(2);
  });

  it("downscales when the output would exceed the pixel budget", () => {
    const scale = rasterBudgetScale(5000, 5000, 2);
    expect(5000 * scale * 5000 * scale).toBeLessThanOrEqual(CLOUD_MAX_RASTER_PIXELS + 1);
  });

  it("downscales when a side would exceed the cloud side limit", () => {
    const scale = rasterBudgetScale(9000, 100, 2);
    expect(scale).toBeLessThanOrEqual(CLOUD_MAX_RASTER_SIDE / 9000);
  });

  it("warns when the cloud raster budget forces a downscale", async () => {
    const s = await scene();
    const preset = findPreset("slides-16-9")!;
    const huge = { ...s, width: 6000, height: 4000 };
    const preview = qualityPreview(huge, resolvePreset(preset, "png", { scale: 2 }));
    expect(preview.downscaled).toBe(true);
    expect(preview.warnings.some((warning) => warning.includes("cloud raster limit"))).toBe(true);
  });

  it.each(["svg", "pdf"] as const)("does not apply raster caps to %s previews", async (format) => {
    const s = { ...(await scene()), width: 6000, height: 4000 };
    const preset = findPreset("slides-16-9")!;
    const preview = qualityPreview(s, resolvePreset(preset, format, { scale: 2 }));
    expect(preview.scale).toBe(2);
    expect(preview.downscaled).toBe(false);
    expect(preview.warnings.some((warning) => warning.includes("cloud raster limit"))).toBe(false);
  });

  it("warns when text is too small at the target width", async () => {
    const s = await scene();
    const preset = findPreset("confluence-narrow")!;
    const wide = { ...s, width: 4000, height: 800 };
    const preview = qualityPreview(wide, resolvePreset(preset, "png"));
    expect(preview.warnings.some((warning) => warning.includes("smallest text"))).toBe(true);
  });

  it("measures text in points, so 12 px at 1:1 is 9 pt rather than 12 pt", async () => {
    const s = { ...(await scene()), width: 600, height: 400, items: [{ kind: "text" as const, role: "node-label" as const, x: 0, y: 0, lines: ["x"], size: 12, weight: "regular" as const, anchor: "start" as const }] };
    const preview = qualityPreview(s, resolvePreset(findPreset("slides-16-9")!, "png", { scale: 1 }));
    expect(preview.warnings.some((warning) => warning.includes("smallest text is 9 pt"))).toBe(true);
  });

  it("measures text against the print content area, not the page", async () => {
    const s = { ...(await scene()), width: 800, height: 400, items: [{ kind: "text" as const, role: "node-label" as const, x: 0, y: 0, lines: ["x"], size: 14, weight: "regular" as const, anchor: "start" as const }] };
    const preview = qualityPreview(s, resolvePreset(findPreset("a4-portrait")!, "pdf"));
    expect(preview.warnings.some((warning) => warning.includes("smallest text is 8.5 pt"))).toBe(true);
    const fullPage = resolvePreset(findPreset("a4-portrait")!, "pdf", { margins: { top: 0, right: 0, bottom: 0, left: 0 } });
    const page = qualityPreview(s, fullPage);
    expect(page.warnings.some((warning) => warning.includes("smallest text"))).toBe(false);
  });

  it("does not warn about text size for a scene without text", async () => {
    const s = { ...(await scene()), width: 4000, height: 800, items: [] };
    const preview = qualityPreview(s, resolvePreset(findPreset("confluence-narrow")!, "png"));
    expect(preview.warnings.some((warning) => warning.includes("smallest text"))).toBe(false);
  });

  it("warns about extreme aspect ratios", async () => {
    const s = await scene();
    const preset = findPreset("raw")!;
    const thin = { ...s, width: 5000, height: 100 };
    const preview = qualityPreview(thin, resolvePreset(preset, "png"));
    expect(preview.warnings.some((warning) => warning.includes("thin strip"))).toBe(true);
  });
});
