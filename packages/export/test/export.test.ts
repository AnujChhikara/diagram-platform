import { describe, expect, it } from "vitest";
import { SourceError, decodeSource, encodeSource, readEmbeddedSource, svgToJpeg, svgToPdf, svgToPng } from "../src/index.ts";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60" viewBox="0 0 120 60"><style>.box{fill:#eef2ff;stroke:#4c5bd4}</style><rect class="box" x="10" y="10" width="100" height="40"/><text x="20" y="35" font-size="14" font-weight="600">Hello</text></svg>';
const SOURCE = { entry: "a.dg", files: { "a.dg": 'flow "Ünïcode ✓"\na -> b\n', "model.dg": "model m\n" } };

describe("embedded source", () => {
  it("survives a round trip through a PNG", () => {
    const png = svgToPng(SVG, { scale: 1, source: encodeSource(SOURCE) });
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(readEmbeddedSource(png)).toEqual(SOURCE);
  });

  it("reads the source back from SVG metadata", () => {
    const escaped = encodeSource(SOURCE).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const svg = SVG.replace("<style>", `<metadata id="dg-source">${escaped}</metadata><style>`);
    expect(readEmbeddedSource(Buffer.from(svg))).toEqual(SOURCE);
  });

  it("explains files without a source or with a broken one", () => {
    expect(() => readEmbeddedSource(svgToPng(SVG, { scale: 1 }))).toThrow(SourceError);
    expect(() => decodeSource('{"dg":1,"entry":"x.dg","files":{}}')).toThrow(/incomplete/);
    expect(() => decodeSource("not json")).toThrow(/not valid JSON/);
  });
});

describe("JPEG and PDF", () => {
  it("writes a JPEG at the requested scale", () => {
    const jpeg = svgToJpeg(SVG, { scale: 2 });
    expect([...jpeg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  });

  it("writes a one-page vector PDF with the fonts and source attached", async () => {
    const pdf = await svgToPdf(SVG, { width: 120, height: 60, title: "Hello", attachments: SOURCE.files });
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text).toContain("/MediaBox [0 0 90 45]");
    expect(text).toContain("/FontFile2");
    expect(text).toContain("/EmbeddedFile");
    expect(text).toContain("(a.dg)");
  });

  it("draws separate text as real strings with spaces", async () => {
    const pdf = await svgToPdf(SVG, { width: 120, height: 60, texts: [{ x: 10, y: 30, lines: ["Orders DB"], size: 14, semibold: false, anchor: "start", fill: "#1f2933", halo: "#ffffff" }] });
    expect(pdf.toString("latin1")).toContain("/FontFile2");
  });
});
