import { crc32, deflateSync, inflateSync } from "node:zlib";

export const SOURCE_KEY = "dg-source";
export const SOURCE_VERSION = 1;

export type EmbeddedSource = { entry: string; files: Record<string, string> };

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SVG_METADATA = new RegExp(`<metadata id="${SOURCE_KEY}">([\\s\\S]*?)</metadata>`);

export class SourceError extends Error {}

export function encodeSource(source: EmbeddedSource): string {
  return JSON.stringify({ dg: SOURCE_VERSION, entry: source.entry, files: source.files });
}

export function decodeSource(text: string): EmbeddedSource {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new SourceError("the embedded dg source is not valid JSON");
  }
  const record = value as { dg?: unknown; entry?: unknown; files?: unknown };
  const files = record.files as Record<string, unknown> | undefined;
  if (record.dg !== SOURCE_VERSION || typeof record.entry !== "string" || typeof files !== "object" || files === null) {
    throw new SourceError("the embedded dg source has an unknown format");
  }
  if (!Object.values(files).every((file) => typeof file === "string") || !(record.entry in files)) {
    throw new SourceError("the embedded dg source is incomplete");
  }
  return { entry: record.entry, files: files as Record<string, string> };
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, crc]);
}

function chunks(png: Buffer): { type: string; start: number; end: number; data: Buffer }[] {
  if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new SourceError("not a PNG file");
  const list: { type: string; start: number; end: number; data: Buffer }[] = [];
  for (let offset = 8; offset + 12 <= png.length; ) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    const end = offset + 12 + length;
    list.push({ type, start: offset, end, data: png.subarray(offset + 8, offset + 8 + length) });
    offset = end;
  }
  return list;
}

export function embedInPng(png: Buffer, payload: string): Buffer {
  const iend = chunks(png).find((item) => item.type === "IEND");
  if (!iend) throw new SourceError("PNG has no end chunk");
  const header = Buffer.from(`${SOURCE_KEY}\0\u0001\u0000\0\0`, "latin1");
  const text = chunk("iTXt", Buffer.concat([header, deflateSync(Buffer.from(payload, "utf8"))]));
  return Buffer.concat([png.subarray(0, iend.start), text, png.subarray(iend.start)]);
}

export function readPngSource(png: Buffer): string | undefined {
  for (const item of chunks(png)) {
    if (item.type !== "iTXt") continue;
    const keywordEnd = item.data.indexOf(0);
    if (item.data.toString("latin1", 0, keywordEnd) !== SOURCE_KEY) continue;
    const compressed = item.data[keywordEnd + 1] === 1;
    const languageEnd = item.data.indexOf(0, keywordEnd + 3);
    const translatedEnd = item.data.indexOf(0, languageEnd + 1);
    const body = item.data.subarray(translatedEnd + 1);
    return (compressed ? inflateSync(body) : body).toString("utf8");
  }
  return undefined;
}

export function readSvgSource(svg: string): string | undefined {
  const match = SVG_METADATA.exec(svg);
  if (!match) return undefined;
  return match[1]!.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

export function readEmbeddedSource(bytes: Buffer): EmbeddedSource {
  const text = bytes.subarray(0, 8).equals(PNG_SIGNATURE) ? readPngSource(bytes) : readSvgSource(bytes.toString("utf8"));
  if (text === undefined) throw new SourceError("no dg source is embedded in this file; export it again with the source included");
  return decodeSource(text);
}
