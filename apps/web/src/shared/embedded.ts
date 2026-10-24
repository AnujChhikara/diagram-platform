import { EMBEDDED_FILE_MAX_BYTES, SOURCE_JSON_MAX_BYTES } from "@dg/export/source-limits";

export type EmbeddedSource = { entry: string; files: Record<string, string> };

const SOURCE_KEY = "dg-source";
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const SVG_METADATA = /<metadata id="dg-source">([\s\S]*?)<\/metadata>/;
const SOURCE_TOO_LARGE = "the embedded dg source exceeds 8 MiB; open the .dg files directly or reduce the included dependencies";
const FILE_TOO_LARGE = "this file is larger than 32 MiB; dg only opens embedded sources from files up to 32 MiB";
const PNG_TRUNCATED = "the PNG is truncated or has a malformed chunk";
const ITXT_MALFORMED = "the PNG's dg source chunk is malformed";
const ITXT_METHOD = "the PNG's dg source uses an unsupported compression method";
const SOURCE_CORRUPT = "the embedded dg source is corrupt or truncated";

class TooLargeError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((value, index) => bytes[index] === value);
}

export function utf8Length(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length && (text.charCodeAt(index + 1) & 0xfc00) === 0xdc00) {
      bytes += 4;
      index++;
    } else bytes += 3;
  }
  return bytes;
}

export async function readLimited(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        throw new TooLargeError(SOURCE_TOO_LARGE);
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

async function inflate(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"));
  try {
    return new TextDecoder().decode(await readLimited(stream, SOURCE_JSON_MAX_BYTES));
  } catch (error) {
    if (error instanceof TooLargeError) throw error;
    throw new Error(SOURCE_CORRUPT);
  }
}

async function pngText(bytes: Uint8Array): Promise<string | undefined> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder("latin1");
  for (let offset = 8; offset < bytes.length; ) {
    if (offset + 12 > bytes.length) throw new Error(PNG_TRUNCATED);
    const length = view.getUint32(offset);
    const end = offset + 12 + length;
    if (end > bytes.length) throw new Error(PNG_TRUNCATED);
    const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    offset = end;
    if (type === "IEND") break;
    if (type !== "iTXt") continue;
    const keywordEnd = data.indexOf(0);
    if (keywordEnd < 0) throw new Error(ITXT_MALFORMED);
    if (decoder.decode(data.subarray(0, keywordEnd)) !== SOURCE_KEY) continue;
    const compressed = data[keywordEnd + 1];
    const method = data[keywordEnd + 2];
    const languageEnd = data.indexOf(0, keywordEnd + 3);
    const translatedEnd = languageEnd < 0 ? -1 : data.indexOf(0, languageEnd + 1);
    if (compressed === undefined || method === undefined || compressed > 1 || translatedEnd < 0) throw new Error(ITXT_MALFORMED);
    if (method !== 0) throw new Error(ITXT_METHOD);
    const body = data.subarray(translatedEnd + 1);
    if (compressed === 1) return inflate(body);
    if (body.length > SOURCE_JSON_MAX_BYTES) throw new Error(SOURCE_TOO_LARGE);
    return new TextDecoder().decode(body);
  }
  return undefined;
}

function svgText(text: string): string | undefined {
  const match = SVG_METADATA.exec(text);
  return match ? match[1]!.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") : undefined;
}

export async function readEmbeddedSource(file: Blob): Promise<EmbeddedSource | undefined> {
  if (file.size > EMBEDDED_FILE_MAX_BYTES) throw new Error(FILE_TOO_LARGE);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = isPng(bytes) ? await pngText(bytes) : svgText(new TextDecoder().decode(bytes));
  if (text === undefined) return undefined;
  if (utf8Length(text) > SOURCE_JSON_MAX_BYTES) throw new Error(SOURCE_TOO_LARGE);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  const { dg, entry, files } = value;
  if (dg !== 1 || typeof entry !== "string" || !isRecord(files)) return undefined;
  if (!Object.hasOwn(files, entry) || !Object.values(files).every((item) => typeof item === "string")) return undefined;
  return { entry, files: files as Record<string, string> };
}
