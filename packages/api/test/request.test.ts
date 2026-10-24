import { describe, expect, it } from "vitest";
import { BadRequest, importAny, importFromMermaid, MAX_IMPORT_BYTES, MAX_SOURCE_BYTES, readRenderRequest } from "../src/index.ts";

const encoder = new TextEncoder();

function multibyteTextAt(prefix: string, byteLimit: number): string {
  const remaining = byteLimit - encoder.encode(prefix).byteLength;
  if (remaining < 0) throw new Error("prefix exceeds byte limit");
  return `${prefix}${"😀".repeat(Math.floor(remaining / 4))}${"x".repeat(remaining % 4)}`;
}

describe("shared render request parser", () => {
  it.each(["toString", "constructor", "__proto__"])("requires an own entry file for %s", (entry) => {
    expect(() => readRenderRequest({ files: { "diagram.dg": "flow\n" }, entry })).toThrow(BadRequest);
  });

  it("keeps array rejection and accepts own filenames including prototype names", () => {
    expect(() => readRenderRequest({ files: ["flow\n"], entry: "0" })).toThrow(/files must be an object/);

    for (const entry of ["constructor", "__proto__", "toString"]) {
      const files: Record<string, string> = {};
      Object.defineProperty(files, entry, { value: "flow\n", enumerable: true });
      expect(readRenderRequest({ files, entry }).entry).toBe(entry);
    }
  });

  it("counts render source bytes as UTF-8 and accepts the exact byte limit", () => {
    const source = multibyteTextAt("flow\n", MAX_SOURCE_BYTES);
    expect(encoder.encode(source).byteLength).toBe(MAX_SOURCE_BYTES);
    expect(readRenderRequest({ files: { "diagram.dg": source }, entry: "diagram.dg" }).files["diagram.dg"]).toBe(source);
    expect(() => readRenderRequest({ files: { "diagram.dg": `${source}x` }, entry: "diagram.dg" })).toThrow(/too large/);
  });
});

describe("shared import text byte limits", () => {
  const mermaidPrefix = "flowchart TD\nA --> B\n%%";

  it("counts Mermaid import bytes as UTF-8 and accepts the exact byte limit", () => {
    const mermaid = multibyteTextAt(mermaidPrefix, MAX_SOURCE_BYTES);
    expect(encoder.encode(mermaid).byteLength).toBe(MAX_SOURCE_BYTES);
    expect(() => importFromMermaid({ mermaid })).not.toThrow();
    expect(() => importFromMermaid({ mermaid: `${mermaid}x` })).toThrow(/under 256 KB/);
  });

  it("counts general import bytes as UTF-8 and accepts the exact byte limit", () => {
    const text = multibyteTextAt(mermaidPrefix, MAX_IMPORT_BYTES);
    expect(encoder.encode(text).byteLength).toBe(MAX_IMPORT_BYTES);
    expect(() => importAny({ text, format: "mermaid" })).not.toThrow();
    expect(() => importAny({ text: `${text}x`, format: "mermaid" })).toThrow(/under 2 MB/);
  });
});
