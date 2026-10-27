import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { SourceError, decodeSource, embedInPng, encodeSource, readEmbeddedSource, readPngSource, svgToPng } from "../src/index.ts";
import { EMBEDDED_FILE_MAX_BYTES, SOURCE_JSON_MAX_BYTES } from "../src/source-limits.ts";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60" viewBox="0 0 120 60"><rect x="10" y="10" width="100" height="40"/></svg>';
const SOURCE = { entry: "a.dg", files: { "a.dg": 'flow "Ünïcode ✓"\na -> b\n', "model.dg": "model m\n" } };
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const OVERHEAD = Buffer.byteLength('{"dg":1,"entry":"a.dg","files":{"a.dg":""}}');

function chunk(type: string, data: Buffer, length = data.length): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(length);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, data, Buffer.alloc(4)]);
}

function itxt(flag: number, method: number, body: Buffer): Buffer {
  return chunk("iTXt", Buffer.concat([Buffer.from("dg-source\0", "latin1"), Buffer.from([flag, method]), Buffer.from("\0\0", "latin1"), body]));
}

function png(...chunks: Buffer[]): Buffer {
  return Buffer.concat([PNG_SIGNATURE, ...chunks, chunk("IEND", Buffer.alloc(0))]);
}

function sourceJson(bytes: number): string {
  const head = '{"dg":1,"entry":"a.dg","files":{"a.dg":"';
  const tail = '"}}';
  return head + "a".repeat(bytes - head.length - tail.length) + tail;
}

describe("bounded source reads", () => {
  it("keeps ordinary sources readable in compressed and plain PNG chunks", () => {
    const text = encodeSource(SOURCE);
    expect(readEmbeddedSource(embedInPng(svgToPng(SVG, { scale: 1 }), text))).toEqual(SOURCE);
    expect(readPngSource(png(itxt(0, 0, Buffer.from(text))))).toBe(text);
  });

  it("accepts a source exactly at the limit", () => {
    const text = sourceJson(SOURCE_JSON_MAX_BYTES);
    const read = readEmbeddedSource(embedInPng(svgToPng(SVG, { scale: 1 }), text));
    expect(read.files["a.dg"]).toHaveLength(SOURCE_JSON_MAX_BYTES - OVERHEAD);
  });

  it("refuses a compressed source one byte over the limit", () => {
    const file = png(itxt(1, 0, deflateSync(Buffer.from(sourceJson(SOURCE_JSON_MAX_BYTES + 1)))));
    expect(() => readEmbeddedSource(file)).toThrow(SourceError);
    expect(() => readEmbeddedSource(file)).toThrow(/8 MiB/);
  });

  it("refuses a plain PNG source one byte over the limit", () => {
    expect(() => readPngSource(png(itxt(0, 0, Buffer.from(sourceJson(SOURCE_JSON_MAX_BYTES + 1)))))).toThrow(/8 MiB/);
  });

  it("refuses plain SVG metadata one byte over the limit", () => {
    const svg = `<svg><metadata id="dg-source">${sourceJson(SOURCE_JSON_MAX_BYTES + 1)}</metadata></svg>`;
    expect(() => readEmbeddedSource(Buffer.from(svg))).toThrow(/8 MiB/);
  });

  it("refuses a file over the embedded file limit before parsing it", () => {
    expect(() => readEmbeddedSource(Buffer.alloc(EMBEDDED_FILE_MAX_BYTES + 1))).toThrow(/32 MiB/);
  });

  it("counts UTF-8 bytes rather than characters", () => {
    const chars = Math.ceil(SOURCE_JSON_MAX_BYTES * 0.6);
    const text = `{"dg":1,"entry":"a.dg","files":{"a.dg":"${"é".repeat(chars)}"}}`;
    expect(text.length).toBeLessThan(SOURCE_JSON_MAX_BYTES);
    expect(() => decodeSource(text)).toThrow(/8 MiB/);
  });

  it("accepts multibyte sources whose UTF-8 size fits the limit", () => {
    const source = { entry: "a.dg", files: { "a.dg": "✓".repeat(Math.floor((SOURCE_JSON_MAX_BYTES - OVERHEAD) / 3)) } };
    expect(readEmbeddedSource(embedInPng(svgToPng(SVG, { scale: 1 }), encodeSource(source)))).toEqual(source);
  });

  it("refuses to write a source the reader would refuse", () => {
    expect(() => encodeSource({ entry: "a.dg", files: { "a.dg": "a".repeat(SOURCE_JSON_MAX_BYTES) } })).toThrow(/8 MiB/);
    expect(() => embedInPng(svgToPng(SVG, { scale: 1 }), sourceJson(SOURCE_JSON_MAX_BYTES + 1))).toThrow(SourceError);
  });
});

describe("malformed PNG chunks and headers", () => {
  it("rejects truncated chunks instead of reading partial data", () => {
    expect(() => readPngSource(Buffer.concat([PNG_SIGNATURE, chunk("iTXt", Buffer.from("dg-source\0\u0001\u0000\0\0x"), 1000)]))).toThrow(/truncated/);
    expect(() => readPngSource(Buffer.concat([PNG_SIGNATURE, Buffer.from([0, 0, 0])]))).toThrow(/truncated/);
    expect(() => readPngSource(Buffer.concat([PNG_SIGNATURE, chunk("iTXt", Buffer.alloc(0), 0xffffffff)]))).toThrow(/truncated/);
  });

  it("ignores bytes after the end chunk", () => {
    const file = Buffer.concat([png(itxt(0, 0, Buffer.from(encodeSource(SOURCE)))), Buffer.from([1, 2, 3, 4, 5])]);
    expect(readEmbeddedSource(file)).toEqual(SOURCE);
  });

  it("rejects unknown compression methods and invalid compression flags", () => {
    expect(() => readPngSource(png(itxt(1, 1, deflateSync(Buffer.from("{}")))))).toThrow(/unsupported compression method/);
    expect(() => readPngSource(png(itxt(2, 0, Buffer.from("{}"))))).toThrow(/malformed/);
  });

  it("rejects iTXt headers without their terminators", () => {
    expect(() => readPngSource(png(chunk("iTXt", Buffer.from("dg-source\0\u0001\u0000"))))).toThrow(/malformed/);
    expect(() => readPngSource(png(chunk("iTXt", Buffer.from("dg-source"))))).toThrow(/malformed/);
  });

  it("rejects corrupt or truncated compressed data", () => {
    expect(() => readPngSource(png(itxt(1, 0, Buffer.from("not deflate"))))).toThrow(/corrupt or truncated/);
    const cut = deflateSync(Buffer.from(encodeSource(SOURCE))).subarray(0, 8);
    expect(() => readPngSource(png(itxt(1, 0, cut)))).toThrow(SourceError);
  });
});

describe("browser-safe source paths", () => {
  it("imports and round-trips text sources without a Buffer global", () => {
    const source = { entry: "a.dg", files: { "a.dg": 'flow "Ünïcode ✓"\na -> b\n', "model.dg": "model m\n" } };
    const moduleUrl = new URL("../src/source.ts", import.meta.url).href;
    const script = `
      globalThis.Buffer = undefined;
      const { decodeSource, encodeSource } = await import(${JSON.stringify(moduleUrl)});
      const source = ${JSON.stringify(source)};
      const text = encodeSource(source);
      if (JSON.stringify(decodeSource(text)) !== JSON.stringify(source)) throw new Error("source round-trip failed without Buffer");
      console.log("ok");
    `;
    const output = execFileSync(process.execPath, ["--input-type=module", "--eval", script], { encoding: "utf8" });
    expect(output.trim()).toBe("ok");
  });
});

describe("source metadata shape", () => {
  it.each([
    ["null", "null", /unknown format/],
    ["a number", "1", /unknown format/],
    ["a string", '"x"', /unknown format/],
    ["an array", "[]", /unknown format/],
    ["null files", '{"dg":1,"entry":"a.dg","files":null}', /unknown format/],
    ["array files", '{"dg":1,"entry":"a.dg","files":[]}', /unknown format/],
    ["an inherited entry", '{"dg":1,"entry":"constructor","files":{}}', /incomplete/],
    ["an inherited prototype key", '{"dg":1,"entry":"toString","files":{"a.dg":"x"}}', /incomplete/],
  ])("rejects %s with a SourceError", (_, text, message) => {
    expect(() => decodeSource(text)).toThrow(SourceError);
    expect(() => decodeSource(text)).toThrow(message);
  });

  it("accepts an own entry key", () => {
    expect(decodeSource('{"dg":1,"entry":"a.dg","files":{"a.dg":"x"}}')).toEqual({ entry: "a.dg", files: { "a.dg": "x" } });
  });
});
