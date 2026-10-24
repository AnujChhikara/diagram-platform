import { deflateRawSync, inflateRawSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImportError, importDrawio } from "../src/index.ts";

vi.mock("node:zlib", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:zlib")>();
  return { ...actual, inflateRawSync: vi.fn(actual.inflateRawSync) };
});

const COMPRESSED = `<mxfile><diagram>${deflateRawSync(Buffer.from("%3CmxGraphModel%3E%3C%2FmxGraphModel%3E")).toString("base64")}</diagram></mxfile>`;

function failInflateWith(error: unknown): void {
  vi.mocked(inflateRawSync).mockImplementationOnce(() => {
    throw error;
  });
}

describe("draw.io decompression error shapes", () => {
  beforeEach(() => {
    vi.mocked(inflateRawSync).mockClear();
  });

  it("treats a code-less workerd cap RangeError as the size limit", () => {
    failInflateWith(new RangeError("Memory limit exceeded"));
    expect(() => importDrawio(COMPRESSED)).toThrow(ImportError);
    failInflateWith(new RangeError("Memory limit exceeded"));
    expect(() => importDrawio(COMPRESSED)).toThrow(/2 MiB/);
  });

  it("keeps the Node ERR_BUFFER_TOO_LARGE code as the size limit", () => {
    failInflateWith(Object.assign(new RangeError("Cannot create a Buffer larger than 6291456 bytes"), { code: "ERR_BUFFER_TOO_LARGE" }));
    expect(() => importDrawio(COMPRESSED)).toThrow(/2 MiB/);
  });

  it("does not map other RangeErrors to the size limit", () => {
    failInflateWith(new RangeError("invalid distance too far back"));
    expect(() => importDrawio(COMPRESSED)).toThrow(/could not decompress this draw\.io diagram/);
  });

  it("does not map a RangeError with a different code to the size limit", () => {
    failInflateWith(Object.assign(new RangeError("Memory limit exceeded"), { code: "ERR_OTHER" }));
    expect(() => importDrawio(COMPRESSED)).toThrow(/could not decompress this draw\.io diagram/);
  });

  it("does not map a plain Error with the cap message to the size limit", () => {
    failInflateWith(new Error("Memory limit exceeded"));
    expect(() => importDrawio(COMPRESSED)).toThrow(/could not decompress this draw\.io diagram/);
  });
});
