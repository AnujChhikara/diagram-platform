import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BadRequest, formatSource, importAny, loadExamples, readPngRequest, readRenderRequest, render, renderPng } from "../src/api.ts";

const EXAMPLES = loadExamples(fileURLToPath(new URL("../../../examples", import.meta.url)));

describe("request validation", () => {
  it("accepts a well-formed render request", () => {
    expect(readRenderRequest({ files: { "a.dg": "flow" }, entry: "a.dg", theme: "dark" })).toEqual({
      files: { "a.dg": "flow" },
      entry: "a.dg",
      theme: "dark",
    });
  });

  it.each([
    [null, "expected a JSON object"],
    [{ files: [], entry: "a.dg" }, "files must be an object"],
    [{ files: { "a.dg": 1 }, entry: "a.dg" }, "file a.dg must be a string"],
    [{ files: { "a.dg": "flow" }, entry: "b.dg" }, "entry must name one of the files"],
    [{ files: { "a.dg": "flow" }, entry: "a.dg", theme: "pink" }, "unknown theme"],
    [{ files: { "a.dg": "x".repeat(300 * 1024) }, entry: "a.dg" }, "file a.dg is too large"],
  ])("rejects %j", (body, message) => {
    expect(() => readRenderRequest(body)).toThrow(new BadRequest(message));
  });

  it("bounds the PNG scale", () => {
    expect(() => readPngRequest({ files: { "a.dg": "flow" }, entry: "a.dg", scale: 50 })).toThrow(BadRequest);
    expect(readPngRequest({ files: { "a.dg": "flow" }, entry: "a.dg", scale: 3, docs: true })).toMatchObject({ scale: 3, docs: true });
  });
});

describe("render", () => {
  it("renders an example that uses the system model", async () => {
    const result = await render({ files: EXAMPLES, entry: "place-order.dg", theme: "light" });
    expect(result.ok).toBe(true);
    expect(result.kind).toBe("sequence");
    expect(result.title).toBe("Place an order");
    expect(result.svg).toContain("<svg");
    expect(result.width).toBeGreaterThan(0);
  });

  it("leaves the background out when asked, for embedding on a page", async () => {
    const withBackground = await render({ files: EXAMPLES, entry: "assign-ticket.dg" });
    const without = await render({ files: EXAMPLES, entry: "assign-ticket.dg", background: false });
    expect(withBackground.svg).toContain('class="bg"');
    expect(without.svg).not.toContain('class="bg"');
    expect(() => readRenderRequest({ files: { "a.dg": "flow" }, entry: "a.dg", background: "no" })).toThrow(BadRequest);
  });

  it("returns diagnostics and no SVG for a broken file", async () => {
    const result = await render({ files: { "a.dg": "flow\nsetp a" }, entry: "a.dg" });
    expect(result.ok).toBe(false);
    expect(result.svg).toBeUndefined();
    expect(result.diagnostics[0]).toMatchObject({ code: "E102", fix: { text: "step" } });
  });

  it("renders a page-width PNG for Google Docs", async () => {
    const png = await renderPng({ files: EXAMPLES, entry: "place-order.dg", docs: true });
    expect(Buffer.isBuffer(png)).toBe(true);
    expect((png as Buffer).readUInt32BE(16)).toBe(1872);
  });

  it("formats a messy file into canonical form", () => {
    const result = formatSource({ files: { "a.dg": 'flow   "A"\na->b: yes' }, entry: "a.dg" });
    expect(result.text).toBe('flow "A"\n\na -> b "yes"\n');
  });
});

describe("drag handles", () => {
  it("returns a handle per node in image pixels, with its pin in layout units", async () => {
    const result = await render({ files: { "a.dg": "flow\na -> b\n\n@layout\npin b 300 40\n" }, entry: "a.dg" });
    const b = result.handles!.find((handle) => handle.id === "b")!;
    expect(b).toMatchObject({ pinned: true, pin: { x: 300, y: 40 } });
    expect(b.x).toBeCloseTo(300 + result.offset!.x);
    expect(b.y).toBeCloseTo(40 + result.offset!.y);
  });

  it("returns no handles for kinds laid out automatically", async () => {
    const result = await render({ files: { "s.dg": "sequence\na -> b: hi" }, entry: "s.dg" });
    expect(result.handles).toBeUndefined();
  });
});

describe("file exports", () => {
  it("renders PDF and JPEG, and embeds the source in PNG and on request in SVG", async () => {
    const files = { "a.dg": "flow\na -> b\n" };
    const pdf = await renderPng({ files, entry: "a.dg", format: "pdf" });
    expect((pdf as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    const jpeg = await renderPng({ files, entry: "a.dg", format: "jpeg" });
    expect([...(jpeg as Buffer).subarray(0, 2)]).toEqual([0xff, 0xd8]);
    const png = await renderPng({ files, entry: "a.dg" });
    expect((png as Buffer).includes(Buffer.from("dg-source"))).toBe(true);
    expect((await render({ files, entry: "a.dg", source: true })).svg).toContain('<metadata id="dg-source">');
    expect((await render({ files, entry: "a.dg" })).svg).not.toContain("dg-source");
  });

  it("rejects unknown formats", () => {
    expect(() => readPngRequest({ files: { "a.dg": "flow" }, entry: "a.dg", format: "gif" })).toThrow(BadRequest);
  });
});

describe("importing other formats", () => {
  it("detects and converts PlantUML, and rejects bad requests", () => {
    const result = importAny({ text: "@startuml\nAlice -> Bob : hi\n@enduml" });
    expect(result).toMatchObject({ format: "plantuml", kind: "sequence" });
    expect(result.source).toContain("Alice -> Bob: hi");
    expect(() => importAny({ text: "x", format: "visio" })).toThrow(BadRequest);
    expect(() => importAny({ text: "<svg/>", format: "drawio" })).toThrow(BadRequest);
  });
});
