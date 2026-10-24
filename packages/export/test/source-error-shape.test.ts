import { deflateSync, inflateSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SourceError, readPngSource } from "../src/source.ts";

vi.mock("node:zlib", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:zlib")>();
  return { ...actual, inflateSync: vi.fn(actual.inflateSync) };
});

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, data, Buffer.alloc(4)]);
}

function compressedSourcePng(): Buffer {
  const body = deflateSync(Buffer.from("{}"));
  const data = Buffer.concat([Buffer.from("dg-source\0\u0001\u0000\0\0", "latin1"), body]);
  return Buffer.concat([PNG_SIGNATURE, chunk("iTXt", data), chunk("IEND", Buffer.alloc(0))]);
}

function failInflateWith(error: unknown): void {
  vi.mocked(inflateSync).mockImplementationOnce(() => {
    throw error;
  });
}

describe("source decompression error shapes", () => {
  beforeEach(() => {
    vi.mocked(inflateSync).mockClear();
  });

  it("treats a code-less workerd cap RangeError as the size limit", () => {
    failInflateWith(new RangeError("Memory limit exceeded"));
    expect(() => readPngSource(compressedSourcePng())).toThrow(SourceError);
    failInflateWith(new RangeError("Memory limit exceeded"));
    expect(() => readPngSource(compressedSourcePng())).toThrow(/8 MiB/);
  });

  it("keeps the Node ERR_BUFFER_TOO_LARGE code as the size limit", () => {
    failInflateWith(Object.assign(new RangeError("Cannot create a Buffer larger than 8388608 bytes"), { code: "ERR_BUFFER_TOO_LARGE" }));
    expect(() => readPngSource(compressedSourcePng())).toThrow(/8 MiB/);
  });

  it("does not map other RangeErrors to the size limit", () => {
    failInflateWith(new RangeError("invalid distance too far back"));
    expect(() => readPngSource(compressedSourcePng())).toThrow(/corrupt or truncated/);
  });

  it("does not map a RangeError with a different code to the size limit", () => {
    failInflateWith(Object.assign(new RangeError("Memory limit exceeded"), { code: "ERR_OTHER" }));
    expect(() => readPngSource(compressedSourcePng())).toThrow(/corrupt or truncated/);
  });

  it("does not map a plain Error with the cap message to the size limit", () => {
    failInflateWith(new Error("Memory limit exceeded"));
    expect(() => readPngSource(compressedSourcePng())).toThrow(/corrupt or truncated/);
  });

  it("does not map non-error throws to the size limit", () => {
    failInflateWith("Memory limit exceeded");
    expect(() => readPngSource(compressedSourcePng())).toThrow(/corrupt or truncated/);
  });
});
