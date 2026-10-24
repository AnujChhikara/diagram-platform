import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ImportError, importDrawio, plainLabel } from "../src/index.ts";
import * as samples from "./samples.ts";

const LIMIT = 2 * 1024 * 1024;
const MODEL = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(samples.DRAWIO_PLAIN)![0];

function withComment(comment: string): string {
  return MODEL.replace("</mxGraphModel>", `<!--${comment}--></mxGraphModel>`);
}

const EMPTY_BYTES = Buffer.byteLength(withComment(""));

function compressed(xml: string): string {
  return `<mxfile><diagram id="a" name="One">${deflateRawSync(Buffer.from(encodeURIComponent(xml))).toString("base64")}</diagram></mxfile>`;
}

describe("draw.io size limits", () => {
  it("imports a plain diagram exactly at the limit", () => {
    expect(importDrawio(withComment("x".repeat(LIMIT - EMPTY_BYTES))).kind).toBe("flow");
  });

  it("refuses a plain diagram one byte over the limit", () => {
    expect(() => importDrawio(withComment("x".repeat(LIMIT - EMPTY_BYTES + 1)))).toThrow(ImportError);
    expect(() => importDrawio(withComment("x".repeat(LIMIT - EMPTY_BYTES + 1)))).toThrow(/2 MiB/);
  });

  it("counts UTF-8 bytes rather than characters in plain diagrams", () => {
    const fits = Math.floor((LIMIT - EMPTY_BYTES) / 2);
    expect(importDrawio(withComment("é".repeat(fits))).kind).toBe("flow");
    expect(() => importDrawio(withComment("é".repeat(fits + 1)))).toThrow(/2 MiB/);
  });

  it("refuses a compressed diagram whose decoded XML is one byte over the limit", () => {
    expect(() => importDrawio(compressed(withComment("x".repeat(LIMIT - EMPTY_BYTES + 1))))).toThrow(/2 MiB/);
  });

  it("imports a compressed diagram at the limit even when its percent-encoding is three times larger", () => {
    expect(importDrawio(compressed(withComment(" ".repeat(LIMIT - EMPTY_BYTES)))).kind).toBe("flow");
  });

  it("refuses compressed data that inflates past the encoded bound", () => {
    const bomb = deflateRawSync(Buffer.alloc(3 * LIMIT + 1)).toString("base64");
    expect(() => importDrawio(`<mxfile><diagram>${bomb}</diagram></mxfile>`)).toThrow(/2 MiB/);
  });

  it("explains malformed compressed diagrams without echoing the payload", () => {
    const truncated = deflateRawSync(Buffer.from(encodeURIComponent(withComment("x".repeat(1000))))).subarray(0, 20).toString("base64");
    expect(() => importDrawio(`<mxfile><diagram>${truncated}</diagram></mxfile>`)).toThrow(/could not decompress this draw\.io diagram/);
    const badEscape = deflateRawSync(Buffer.from("%E0%A4%A")).toString("base64");
    expect(() => importDrawio(`<mxfile><diagram>${badEscape}</diagram></mxfile>`)).toThrow(/could not decompress this draw\.io diagram/);
  });
});

describe("draw.io numeric entities", () => {
  it("keeps numeric references outside Unicode as text instead of crashing", () => {
    expect(plainLabel("&#1114112; &#x110000; ok")).toBe("&#1114112; &#x110000; ok");
    expect(MODEL).toContain('value="Start"');
    const result = importDrawio(MODEL.replace('value="Start"', 'value="Start &#99999999;"'));
    expect(result.source).toContain("&#99999999;");
  });
});
