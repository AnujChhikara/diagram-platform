import opentype, { type Font, type Glyph } from "opentype.js";

export type FontWeight = "regular" | "semibold";

export const FONT_FAMILY = "Inter";
export const FONT_STACK = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
export const CSS_WEIGHT: Record<FontWeight, number> = { regular: 400, semibold: 600 };

// Static relative URLs so Vite rewrites them to bundled asset URLs in the browser;
// in Node ESM they resolve to file:// URLs next to this module.
const FONT_URL_OBJECTS: Record<FontWeight, URL> = {
  regular: new URL("../files/Inter-Regular.ttf", import.meta.url),
  semibold: new URL("../files/Inter-SemiBold.ttf", import.meta.url),
};

/** Fetchable font asset URLs for the browser (hashed Vite assets in production builds). */
export const FONT_URLS: Record<FontWeight, string> = {
  get regular() {
    return FONT_URL_OBJECTS.regular.href;
  },
  get semibold() {
    return FONT_URL_OBJECTS.semibold.href;
  },
};

type NodeFs = typeof import("node:fs");

let fsCache: NodeFs | undefined;

function nodeFs(): NodeFs {
  if (!fsCache) {
    const found = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process
      ?.getBuiltinModule?.("node:fs") as NodeFs | undefined;
    if (!found) {
      throw new Error("@dg/fonts needs provideFonts() with font bytes before measuring text in the browser");
    }
    fsCache = found;
  }
  return fsCache;
}

export const FONT_FILES: Record<FontWeight, string> = {
  get regular() {
    return filePath(FONT_URL_OBJECTS.regular);
  },
  get semibold() {
    return filePath(FONT_URL_OBJECTS.semibold);
  },
};

function filePath(url: URL): string {
  const pathname = decodeURIComponent(url.pathname);
  const onWindows = (globalThis as { process?: { platform?: string } }).process?.platform === "win32";
  return onWindows && /^\/[A-Za-z]:/.test(pathname) ? pathname.slice(1) : pathname;
}

const provided = new Map<FontWeight, ArrayBuffer>();
const loaded = new Map<FontWeight, Font>();

export function provideFonts(bytes: Record<FontWeight, ArrayBuffer>): void {
  for (const weight of Object.keys(bytes) as FontWeight[]) {
    provided.set(weight, bytes[weight]);
    loaded.delete(weight);
  }
}

export function fontBytes(weight: FontWeight): ArrayBuffer {
  const given = provided.get(weight);
  if (given) return given;
  const bytes = nodeFs().readFileSync(filePath(fontUrl(weight)));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function fontUrl(weight: FontWeight): URL {
  return FONT_URL_OBJECTS[weight];
}

function font(weight: FontWeight): Font {
  let cached = loaded.get(weight);
  if (!cached) {
    cached = opentype.parse(fontBytes(weight));
    loaded.set(weight, cached);
  }
  return cached;
}

export function measureText(text: string, size: number, weight: FontWeight = "regular"): number {
  const face = font(weight);
  let units = 0;
  let previous: Glyph | undefined;
  for (const char of text) {
    const glyph = face.charToGlyph(char);
    units += glyph.advanceWidth ?? 0;
    if (previous) units += face.getKerningValue(previous, glyph);
    previous = glyph;
  }
  return (units / face.unitsPerEm) * size;
}

export function wrapText(text: string, size: number, maxWidth: number, weight: FontWeight = "regular"): string[] {
  const words = text.split(/\s+/).filter((word) => word !== "");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current === "" ? word : `${current} ${word}`;
    if (current !== "" && measureText(candidate, size, weight) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current !== "" || lines.length === 0) lines.push(current);
  return lines;
}

export function widestLine(lines: readonly string[], size: number, weight: FontWeight = "regular"): number {
  return Math.max(0, ...lines.map((line) => measureText(line, size, weight)));
}

export const EMBEDDED_FAMILY = "dg-inter";

const STYLE_NAME: Record<FontWeight, string> = { regular: "Regular", semibold: "SemiBold" };

export function fontSubset(weight: FontWeight, text: string): Buffer {
  const face = font(weight);
  const chars = [...new Set([...text].filter((char) => char.trim() !== "" || char === " "))].sort();
  const glyphs = [
    new opentype.Glyph({ name: ".notdef", advanceWidth: face.glyphs.get(0).advanceWidth ?? 0, path: face.glyphs.get(0).path }),
    ...chars.map((char, index) => {
      const glyph = face.charToGlyph(char);
      return new opentype.Glyph({ name: `g${index + 1}`, unicode: char.codePointAt(0)!, advanceWidth: glyph.advanceWidth ?? 0, path: glyph.path });
    }),
  ];
  const subset = new opentype.Font({
    familyName: EMBEDDED_FAMILY,
    styleName: STYLE_NAME[weight],
    unitsPerEm: face.unitsPerEm,
    ascender: face.ascender,
    descender: face.descender,
    glyphs,
  });
  return withFixedDates(Buffer.from(subset.toArrayBuffer()));
}

const FONT_CHECKSUM_MAGIC = 0xb1b0afba;
const HEAD_CREATED = 20;
const HEAD_MODIFIED = 28;
const HEAD_CHECKSUM_ADJUSTMENT = 8;

function checksum(bytes: Buffer, start: number, length: number): number {
  let sum = 0;
  for (let offset = start; offset < start + length; offset += 4) {
    const word = offset + 4 <= bytes.length ? bytes.readUInt32BE(offset) : Buffer.concat([bytes.subarray(offset), Buffer.alloc(4)]).readUInt32BE(0);
    sum = (sum + word) >>> 0;
  }
  return sum;
}

function withFixedDates(font: Buffer): Buffer {
  const tables = font.readUInt16BE(4);
  for (let index = 0; index < tables; index++) {
    const record = 12 + index * 16;
    if (font.toString("latin1", record, record + 4) !== "head") continue;
    const offset = font.readUInt32BE(record + 8);
    const length = font.readUInt32BE(record + 12);
    font.writeBigUInt64BE(0n, offset + HEAD_CREATED);
    font.writeBigUInt64BE(0n, offset + HEAD_MODIFIED);
    font.writeUInt32BE(0, offset + HEAD_CHECKSUM_ADJUSTMENT);
    font.writeUInt32BE(checksum(font, offset, length), record + 4);
    font.writeUInt32BE((FONT_CHECKSUM_MAGIC - checksum(font, 0, font.length)) >>> 0, offset + HEAD_CHECKSUM_ADJUSTMENT);
  }
  return font;
}
