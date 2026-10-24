import { afterEach, describe, expect, it, vi } from "vitest";
import { EMBEDDED_FILE_MAX_BYTES, SOURCE_JSON_MAX_BYTES } from "@dg/export/source-limits";
import { readEmbeddedSource, readLimited, utf8Length } from "../src/shared/embedded.ts";

afterEach(() => vi.unstubAllGlobals());

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

const encoder = new TextEncoder();
const text = (value: string): Uint8Array => encoder.encode(value);

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value);
  return out;
}

function chunk(type: string, data: Uint8Array, length = data.byteLength): Uint8Array {
  return concat([u32(length), text(type), data, new Uint8Array(4)]);
}

function itxt(flag: number, method: number, body: Uint8Array): Uint8Array {
  return chunk("iTXt", concat([text("dg-source\0"), Uint8Array.of(flag, method), text("\0\0"), body]));
}

function png(...chunks: Uint8Array[]): Uint8Array {
  return concat([Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), ...chunks, chunk("IEND", new Uint8Array())]);
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function blob(bytes: Uint8Array): Blob {
  return new Blob([bytes as BlobPart]);
}

function sourceJson(bytes: number): string {
  const head = '{"dg":1,"entry":"a.dg","files":{"a.dg":"';
  const tail = '"}}';
  return head + "a".repeat(bytes - head.length - tail.length) + tail;
}

describe("embedded source reads", () => {
  it("reads ordinary compressed PNG and SVG sources", async () => {
    const source = { entry: "a.dg", files: { "a.dg": 'flow "Ünïcode ✓"\n', "model.dg": "model m\n" } };
    const json = JSON.stringify({ dg: 1, entry: source.entry, files: source.files });
    expect(await readEmbeddedSource(blob(png(itxt(1, 0, await deflate(text(json))))))).toEqual(source);
    const escaped = json.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    expect(await readEmbeddedSource(blob(text(`<svg><metadata id="dg-source">${escaped}</metadata></svg>`)))).toEqual(source);
  });

  it("returns undefined for files without a source or with malformed metadata", async () => {
    expect(await readEmbeddedSource(blob(png()))).toBeUndefined();
    for (const json of ["null", "1", "[]", '{"dg":1,"entry":"a.dg","files":[]}', '{"dg":1,"entry":"constructor","files":{}}', '{"dg":1,"entry":"toString","files":{"a.dg":"x"}}', "not json"]) {
      expect(await readEmbeddedSource(blob(text(`<svg><metadata id="dg-source">${json}</metadata></svg>`))), json).toBeUndefined();
    }
  });

  it("accepts a compressed source exactly at the limit and refuses one byte more", async () => {
    const atLimit = png(itxt(1, 0, await deflate(text(sourceJson(SOURCE_JSON_MAX_BYTES)))));
    const read = await readEmbeddedSource(blob(atLimit));
    expect(read?.files["a.dg"]).toHaveLength(SOURCE_JSON_MAX_BYTES - Buffer.byteLength('{"dg":1,"entry":"a.dg","files":{"a.dg":""}}'));
    const over = png(itxt(1, 0, await deflate(text(sourceJson(SOURCE_JSON_MAX_BYTES + 1)))));
    await expect(readEmbeddedSource(blob(over))).rejects.toThrow(/8 MiB/);
  });

  it("refuses a plain PNG source one byte over the limit", async () => {
    await expect(readEmbeddedSource(blob(png(itxt(0, 0, text(sourceJson(SOURCE_JSON_MAX_BYTES + 1))))))).rejects.toThrow(/8 MiB/);
  });

  it("counts UTF-8 bytes in SVG metadata rather than characters", async () => {
    const chars = Math.ceil(SOURCE_JSON_MAX_BYTES * 0.6);
    const svg = `<svg><metadata id="dg-source">{"dg":1,"entry":"a.dg","files":{"a.dg":"${"é".repeat(chars)}"}}</metadata></svg>`;
    await expect(readEmbeddedSource(blob(text(svg)))).rejects.toThrow(/8 MiB/);
  });

  it("rejects a file over the embedded file limit from its size, before reading it", async () => {
    const arrayBuffer = vi.fn();
    const file = { size: EMBEDDED_FILE_MAX_BYTES + 1, arrayBuffer } as unknown as Blob;
    await expect(readEmbeddedSource(file)).rejects.toThrow(/32 MiB/);
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it("rejects truncated and malformed PNG chunks, headers and methods", async () => {
    await expect(readEmbeddedSource(blob(concat([Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), chunk("iTXt", text("dg-source\0\u0001\u0000\0\0x"), 1000)])))).rejects.toThrow(/truncated/);
    await expect(readEmbeddedSource(blob(png(chunk("iTXt", text("dg-source\0\u0001\u0000")))))).rejects.toThrow(/malformed/);
    await expect(readEmbeddedSource(blob(png(itxt(1, 1, await deflate(text("{}"))))))).rejects.toThrow(/unsupported compression method/);
    await expect(readEmbeddedSource(blob(png(itxt(1, 0, text("not deflate")))))).rejects.toThrow(/corrupt or truncated/);
  });
});

describe("bounded streaming", () => {
  it("stops reading and cancels the stream once the limit is passed", async () => {
    let pulled = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(64 * 1024));
      },
      cancel() {
        cancelled = true;
      },
    });
    await expect(readLimited(stream, SOURCE_JSON_MAX_BYTES)).rejects.toThrow(/8 MiB/);
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThanOrEqual(SOURCE_JSON_MAX_BYTES / (64 * 1024) + 2);
  });

  it("returns every chunk when the stream stays within the limit", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(text("ab"));
        controller.enqueue(text("✓"));
        controller.close();
      },
    });
    expect(new TextDecoder().decode(await readLimited(stream, 16))).toBe("ab✓");
  });

  it("keeps the limit error when cancelling the over-limit stream rejects", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(8));
      },
      cancel() {
        throw new Error("cancel failed");
      },
    });
    await expect(readLimited(stream, 4)).rejects.toThrow(/8 MiB/);
    expect(stream.locked).toBe(false);
  });

  it("releases the reader lock on success, overflow and read errors", async () => {
    const ok = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(text("ok"));
        controller.close();
      },
    });
    await readLimited(ok, 16);
    expect(ok.locked).toBe(false);

    const over = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(8));
        controller.enqueue(new Uint8Array(8));
      },
    });
    await expect(readLimited(over, 4)).rejects.toThrow(/8 MiB/);
    expect(over.locked).toBe(false);

    const failure = new Error("network dropped");
    const broken = new ReadableStream<Uint8Array>({
      pull() {
        throw failure;
      },
    });
    await expect(readLimited(broken, 16)).rejects.toBe(failure);
    expect(broken.locked).toBe(false);
  });

  it("accepts exactly the streamed limit and refuses one byte more", async () => {
    const streamOf = (total: number) => {
      let remaining = total;
      return new ReadableStream<Uint8Array>({
        pull(controller) {
          if (remaining === 0) return controller.close();
          const size = Math.min(64 * 1024, remaining);
          remaining -= size;
          controller.enqueue(new Uint8Array(size));
        },
      });
    };
    expect((await readLimited(streamOf(SOURCE_JSON_MAX_BYTES), SOURCE_JSON_MAX_BYTES)).byteLength).toBe(SOURCE_JSON_MAX_BYTES);
    await expect(readLimited(streamOf(SOURCE_JSON_MAX_BYTES + 1), SOURCE_JSON_MAX_BYTES)).rejects.toThrow(/8 MiB/);
  });

  it("counts UTF-8 bytes the same way TextEncoder does", () => {
    for (const sample of ["abc", "é✓", "😀x", "\uD800", "a\u0080\u07ff\uffff"]) {
      expect(utf8Length(sample)).toBe(encoder.encode(sample).byteLength);
    }
  });
});
