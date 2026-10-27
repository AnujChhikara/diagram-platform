import { crc32, deflateSync, inflateSync } from "node:zlib";
import { EMBEDDED_FILE_MAX_BYTES, SOURCE_JSON_MAX_BYTES } from "./source-limits.ts";

export const SOURCE_KEY = "dg-source";
export const SOURCE_VERSION = 1;

export type EmbeddedSource = { entry: string; files: Record<string, string> };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const SVG_METADATA = new RegExp(`<metadata id="${SOURCE_KEY}">([\\s\\S]*?)</metadata>`);
const DEFLATE_METHOD = 0;
const SOURCE_TOO_LARGE = "the embedded dg source exceeds 8 MiB; open the .dg files directly or reduce the included dependencies";
const FILE_TOO_LARGE = "this file is larger than 32 MiB; dg only reads embedded sources from files up to 32 MiB";
const PNG_TRUNCATED = "the PNG is truncated or has a malformed chunk";
const ITXT_MALFORMED = "the PNG's dg source chunk is malformed";
const ITXT_METHOD = "the PNG's dg source uses an unsupported compression method";
const SOURCE_CORRUPT = "the embedded dg source is corrupt or truncated";

export class SourceError extends Error {}

function isInflateLimit(error: unknown): boolean {
  if ((error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") return true;
  // workerd reports the maxOutputLength cap as a RangeError with no code
  return error instanceof RangeError && (error as { code?: string }).code === undefined && error.message === "Memory limit exceeded";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((value, index) => bytes[index] === value);
}

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

export function encodeSource(source: EmbeddedSource): string {
  const text = JSON.stringify({ dg: SOURCE_VERSION, entry: source.entry, files: source.files });
  if (utf8Length(text) > SOURCE_JSON_MAX_BYTES) throw new SourceError(SOURCE_TOO_LARGE);
  return text;
}

export function decodeSource(text: string): EmbeddedSource {
  if (utf8Length(text) > SOURCE_JSON_MAX_BYTES) throw new SourceError(SOURCE_TOO_LARGE);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new SourceError("the embedded dg source is not valid JSON");
  }
  if (!isRecord(value)) throw new SourceError("the embedded dg source has an unknown format");
  const { dg, entry, files } = value;
  if (dg !== SOURCE_VERSION || typeof entry !== "string" || !isRecord(files)) {
    throw new SourceError("the embedded dg source has an unknown format");
  }
  if (!Object.values(files).every((file) => typeof file === "string") || !Object.hasOwn(files, entry)) {
    throw new SourceError("the embedded dg source is incomplete");
  }
  return { entry, files: files as Record<string, string> };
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
  if (!isPng(png)) throw new SourceError("not a PNG file");
  const list: { type: string; start: number; end: number; data: Buffer }[] = [];
  for (let offset = 8; offset < png.length; ) {
    if (offset + 12 > png.length) throw new SourceError(PNG_TRUNCATED);
    const length = png.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > png.length) throw new SourceError(PNG_TRUNCATED);
    const type = png.toString("latin1", offset + 4, offset + 8);
    list.push({ type, start: offset, end, data: png.subarray(offset + 8, offset + 8 + length) });
    if (type === "IEND") break;
    offset = end;
  }
  return list;
}

export function embedInPng(png: Buffer, payload: string): Buffer {
  if (utf8Length(payload) > SOURCE_JSON_MAX_BYTES) throw new SourceError(SOURCE_TOO_LARGE);
  const iend = chunks(png).find((item) => item.type === "IEND");
  if (!iend) throw new SourceError("PNG has no end chunk");
  const header = Buffer.from(`${SOURCE_KEY}\0\u0001\u0000\0\0`, "latin1");
  const text = chunk("iTXt", Buffer.concat([header, deflateSync(Buffer.from(payload, "utf8"))]));
  const output = Buffer.concat([png.subarray(0, iend.start), text, png.subarray(iend.start)]);
  if (output.length > EMBEDDED_FILE_MAX_BYTES) throw new SourceError("the PNG with the dg source would be larger than 32 MiB; export it at a smaller scale");
  return output;
}

function sourceBytes(body: Buffer, compressed: boolean): Buffer {
  if (!compressed) {
    if (body.length > SOURCE_JSON_MAX_BYTES) throw new SourceError(SOURCE_TOO_LARGE);
    return body;
  }
  try {
    return inflateSync(body, { maxOutputLength: SOURCE_JSON_MAX_BYTES });
  } catch (error) {
    if (isInflateLimit(error)) throw new SourceError(SOURCE_TOO_LARGE);
    throw new SourceError(SOURCE_CORRUPT);
  }
}

export function readPngSource(png: Buffer): string | undefined {
  for (const item of chunks(png)) {
    if (item.type !== "iTXt") continue;
    const keywordEnd = item.data.indexOf(0);
    if (keywordEnd < 0) throw new SourceError(ITXT_MALFORMED);
    if (item.data.toString("latin1", 0, keywordEnd) !== SOURCE_KEY) continue;
    const compressed = item.data[keywordEnd + 1];
    const method = item.data[keywordEnd + 2];
    const languageEnd = item.data.indexOf(0, keywordEnd + 3);
    const translatedEnd = languageEnd < 0 ? -1 : item.data.indexOf(0, languageEnd + 1);
    if (compressed === undefined || method === undefined || compressed > 1 || translatedEnd < 0) throw new SourceError(ITXT_MALFORMED);
    if (method !== DEFLATE_METHOD) throw new SourceError(ITXT_METHOD);
    return sourceBytes(item.data.subarray(translatedEnd + 1), compressed === 1).toString("utf8");
  }
  return undefined;
}

export function readSvgSource(svg: string): string | undefined {
  const match = SVG_METADATA.exec(svg);
  if (!match) return undefined;
  return match[1]!.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

export function readEmbeddedSource(bytes: Buffer): EmbeddedSource {
  if (bytes.length > EMBEDDED_FILE_MAX_BYTES) throw new SourceError(FILE_TOO_LARGE);
  const text = isPng(bytes) ? readPngSource(bytes) : readSvgSource(bytes.toString("utf8"));
  if (text === undefined) throw new SourceError("no dg source is embedded in this file; export it again with the source included");
  return decodeSource(text);
}
