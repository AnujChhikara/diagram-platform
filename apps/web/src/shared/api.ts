import { provideFonts, type FontWeight } from "@dg/fonts";
import type { Diagnostic } from "@dg/dsl";
import { findPreset, isFormatSupported, resolvePreset, type ExportFormat, type ExportPreset, type ExportSettings } from "@dg/core/presets";
import type { Direction, Document, PaletteSpec, Step } from "@dg/model";
import { EMBEDDED_FILE_MAX_BYTES, SOURCE_JSON_MAX_BYTES } from "@dg/export/source-limits";
import type { Scene, Bounds, Handle, LineItem, Point, ShapeItem, TextItem } from "../../../../packages/layout/src/index.ts";
import type { Palette, PaletteOverride } from "@dg/render";
import type { Compiled } from "../../../../packages/core/src/workspace.ts";
import interRegularUrl from "../../../../packages/fonts/files/Inter-Regular.ttf?url";
import interSemiboldUrl from "../../../../packages/fonts/files/Inter-SemiBold.ttf?url";

export type Severity = "error" | "warning";

export type { Diagnostic };

export type DiagramTheme = "auto" | "light" | "dark";

export type Files = Record<string, string>;

export type NodeHandle = {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  group: boolean;
  pinned: boolean;
  pin: { x: number; y: number };
  descendants?: string[];
};

export type RenderResult = {
  ok: boolean;
  kind: string;
  title?: string;
  svg?: string;
  width?: number;
  height?: number;
  handles?: NodeHandle[];
  offset?: { x: number; y: number };
  notes?: string[];
  diagnostics: Diagnostic[];
};

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export const MAX_FILES = 64;
export const MAX_SOURCE_BYTES = 256 * 1024;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_SCALE = 6;
export const DOCS_PAGE_WIDTH_PX = 624;
export const DOCS_PIXEL_RATIO = 3;
export const DOCS_MAX_PIXELS = 25_000_000;
export const LOCAL_EXPORT_MAX_PIXELS = 25_000_000;
export const LOCAL_EXPORT_MAX_SIDE = 8192;
export const PRESET_SVG_MAX_BYTES = 8 * 1024 * 1024;
export const JPEG_QUALITY = 0.9;
export const SOURCE_KEY = "dg-source";
export const SOURCE_VERSION = 1;

const UTF8_ENCODER = new TextEncoder();
const DRAWIO_MAX_BYTES = 2 * 1024 * 1024;
const DRAWIO_TOO_LARGE = "the draw.io diagram is larger than 2 MiB; split it into smaller pages";

export function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).byteLength;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted", "AbortError");
  }
}

function finitePositive(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

const isBrowser = typeof window !== "undefined";

// Vite emits hashed URLs for these bundled TTF assets; no server or Node fs is used.
const BROWSER_FONT_URLS: Record<FontWeight, string> = {
  regular: interRegularUrl,
  semibold: interSemiboldUrl,
};

let browserFonts: Promise<Record<FontWeight, ArrayBuffer>> | undefined;
const fontBase64Cache = new Map<FontWeight, string>();

/** Fetch and register the bundled Inter font bytes with @dg/fonts before measuring text. */
export async function provisionBrowserFonts(signal?: AbortSignal): Promise<Record<FontWeight, ArrayBuffer>> {
  throwIfAborted(signal);
  if (!isBrowser) {
    return {} as Record<FontWeight, ArrayBuffer>;
  }
  browserFonts ??= Promise.all(
    (Object.keys(BROWSER_FONT_URLS) as FontWeight[]).map(async (weight) => {
      const response = await fetch(BROWSER_FONT_URLS[weight]);
      if (!response.ok) throw new ApiError(`font asset unavailable (${response.status})`);
      return [weight, await response.arrayBuffer()] as const;
    }),
  ).then((entries) => {
    const buffers = Object.fromEntries(entries) as Record<FontWeight, ArrayBuffer>;
    provideFonts(buffers);
    return buffers;
  }).catch((error: unknown) => {
    browserFonts = undefined;
    throw error;
  });
  const buffers = await browserFonts;
  throwIfAborted(signal);
  return buffers;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function injectEmbeddedFonts(svg: string, signal?: AbortSignal): Promise<string> {
  const buffers = await provisionBrowserFonts(signal);
  const rules = (Object.keys(buffers) as FontWeight[])
    .filter((weight) => buffers[weight].byteLength > 0)
    .map((weight) => {
      const cssWeight = weight === "semibold" ? 600 : 400;
      let base64 = fontBase64Cache.get(weight);
      if (base64 === undefined) {
        base64 = arrayBufferToBase64(buffers[weight]);
        fontBase64Cache.set(weight, base64);
      }
      return `@font-face{font-family:Inter;font-weight:${cssWeight};font-style:normal;src:url(data:font/ttf;base64,${base64}) format("truetype")}`;
    })
    .join("");
  if (!rules) return svg;
  return svg.replace("<style>", `<style>${rules}`);
}

// Vite eagerly bundles every example .dg file as raw text for offline local use.
const EXAMPLE_MODULES = import.meta.glob("../../../../examples/*.dg", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const BUNDLED_EXAMPLES: Readonly<Files> = Object.fromEntries(
  Object.entries(EXAMPLE_MODULES)
    .map(([path, source]) => [path.split("/").at(-1) ?? path, source] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
);

export function validateBundle(files: unknown, entry: unknown): { files: Files; entry: string } {
  if (typeof files !== "object" || files === null || Array.isArray(files)) {
    throw new ApiError("files must be an object", 400);
  }
  const entries = Object.entries(files);
  if (entries.length > MAX_FILES) {
    throw new ApiError(`at most ${MAX_FILES} files`, 400);
  }
  for (const [name, source] of entries) {
    if (typeof source !== "string") throw new ApiError(`file ${name} must be a string`, 400);
    if (utf8ByteLength(source) > MAX_SOURCE_BYTES) throw new ApiError(`file ${name} is too large`, 400);
  }
  if (typeof entry !== "string" || !Object.hasOwn(files, entry)) {
    throw new ApiError("entry must name one of the files", 400);
  }
  return { files: files as Files, entry };
}

export function paletteOf(colors: PaletteSpec | undefined): PaletteOverride | undefined {
  if (colors === undefined) return undefined;
  return {
    ...colors,
    tones: [colors.tone1, colors.tone2, colors.tone3, colors.tone4, colors.tone5, colors.tone6],
  };
}

export function docsScale(width: number, height: number): number {
  const target = width > DOCS_PAGE_WIDTH_PX ? (DOCS_PAGE_WIDTH_PX * DOCS_PIXEL_RATIO) / width : DOCS_PIXEL_RATIO;
  const cap = Math.sqrt(DOCS_MAX_PIXELS / (width * height));
  return Math.min(target, cap);
}

export function encodeSourcePayload(compiled: Pick<Compiled, "entry" | "sources">): string {
  const text = JSON.stringify({ dg: SOURCE_VERSION, entry: compiled.entry, files: compiled.sources });
  if (utf8ByteLength(text) > SOURCE_JSON_MAX_BYTES) {
    throw new ApiError("the embedded dg source exceeds 8 MiB; open the .dg files directly or reduce the included dependencies", 413);
  }
  return text;
}

async function loadCoreModules() {
  const [workspaceMod, layoutMod, modelMod, renderMod, readabilityMod] = await Promise.all([
    import("../../../../packages/core/src/workspace.ts"),
    import("../../../../packages/layout/src/index.ts"),
    import("@dg/model"),
    import("@dg/render"),
    import("../../../../packages/core/src/readability.ts"),
  ]);
  return { workspaceMod, layoutMod, modelMod, renderMod, readabilityMod };
}

export async function layoutCompiled(
  compiled: Compiled,
  layoutMod: Awaited<ReturnType<typeof loadCoreModules>>["layoutMod"],
  modelMod: Awaited<ReturnType<typeof loadCoreModules>>["modelMod"],
): Promise<Scene> {
  const { doc, used } = compiled;
  const engine = modelMod.KINDS[doc.kind].layout;
  if (engine === "board") return layoutMod.layoutBoard(doc);
  if (engine === "plot") return layoutMod.layoutPlot(doc);
  if (engine === "git") return layoutMod.layoutGit(doc);
  if (engine === "sequence") return layoutMod.layoutSequence(doc, { nodes: used.nodes });
  if (engine === "mindmap") return layoutMod.layoutMindmap(doc);
  if (engine === "gantt") return layoutMod.layoutGantt(doc);
  if (engine === "lanes") return layoutMod.layoutLanes(doc);
  if (engine === "timeline") return layoutMod.layoutTimeline(doc);
  if (engine === "hierarchy") return doc.kind === "tree" ? layoutMod.layoutTreeOutline(doc) : layoutMod.layoutOrgChart(doc);
  if (engine === "orgchart") return layoutMod.layoutOrgChart(doc);
  if (engine === "quadrant") return layoutMod.layoutQuadrant(doc);
  if (engine === "sankey") return layoutMod.layoutSankey(doc);
  if (engine === "venn") return layoutMod.layoutVenn(doc);
  return layoutMod.layoutGraph(doc, doc.kind === "deployment" ? {} : { nodes: used.nodes, edges: used.edges });
}

export async function compileAndLayout(
  files: Files,
  entry: string,
  signal?: AbortSignal,
): Promise<{
  compiled: Compiled;
  scene?: Scene;
  modules: Awaited<ReturnType<typeof loadCoreModules>>;
}> {
  throwIfAborted(signal);
  const [modules] = await Promise.all([loadCoreModules(), provisionBrowserFonts(signal)]);
  throwIfAborted(signal);
  const compiled = modules.workspaceMod.compile(files, entry);
  if (!compiled.ok) return { compiled, modules };
  const scene = await layoutCompiled(compiled, modules.layoutMod, modules.modelMod);
  throwIfAborted(signal);
  return { compiled, scene, modules };
}

export async function renderSvgBrowser(
  scene: Scene,
  options: {
    theme?: DiagramTheme;
    background?: boolean;
    metadata?: string;
    embedFonts?: boolean;
    palette?: PaletteOverride | undefined;
    width?: number;
    height?: number;
    transform?: string;
  },
  signal?: AbortSignal,
): Promise<string> {
  const renderMod = await import("@dg/render");
  throwIfAborted(signal);
  // Always keep renderSvg's embedFonts false to avoid Node Buffer usage inside @dg/fonts fontSubset.
  let svg = renderMod.renderSvg(scene, {
    theme: options.theme ?? "auto",
    background: options.background ?? true,
    embedFonts: false,
    palette: options.palette,
    ...(options.metadata === undefined ? {} : { metadata: options.metadata }),
    ...(options.width === undefined ? {} : { width: options.width }),
    ...(options.height === undefined ? {} : { height: options.height }),
    ...(options.transform === undefined ? {} : { transform: options.transform }),
  });
  if (options.embedFonts) {
    svg = await injectEmbeddedFonts(svg, signal);
  }
  return svg;
}

export async function renderDiagram(
  files: Files,
  entry: string,
  theme: DiagramTheme,
  signal?: AbortSignal,
  background = true,
  source = false,
  fonts = false,
): Promise<RenderResult> {
  const { compiled, scene, modules } = await compileAndLayout(files, entry, signal);
  const response: RenderResult = {
    ok: compiled.ok,
    kind: compiled.doc.kind,
    diagnostics: compiled.diagnostics,
    ...(compiled.doc.title === undefined ? {} : { title: compiled.doc.title }),
  };
  if (!compiled.ok || !scene) return response;

  const svg = await renderSvgBrowser(
    scene,
    {
      theme,
      background,
      embedFonts: fonts,
      palette: paletteOf(compiled.doc.colors),
      ...(source ? { metadata: encodeSourcePayload(compiled) } : {}),
    },
    signal,
  );
  const turnable = modules.modelMod.KINDS[compiled.doc.kind].layout === "layered";
  const result: RenderResult = {
    ...response,
    svg,
    width: scene.width,
    height: scene.height,
    notes: modules.readabilityMod.layoutNotes(scene, turnable),
  };
  if (scene.handles && scene.offset) {
    const offset = scene.offset;
    result.offset = offset;
    result.handles = scene.handles.map((handle) => ({
      ...handle,
      x: handle.x + offset.x,
      y: handle.y + offset.y,
      pin: { x: Math.round(handle.x), y: Math.round(handle.y) },
    }));
  }
  return result;
}

export async function formatDiagram(files: Files, entry: string): Promise<{ text?: string; diagnostics: Diagnostic[] }> {
  const checked = validateBundle(files, entry);
  const [dslMod, workspaceMod] = await Promise.all([
    import("@dg/dsl"),
    import("../../../../packages/core/src/workspace.ts"),
  ]);
  const compiled = workspaceMod.compile(checked.files, checked.entry);
  if (!compiled.ok) return { diagnostics: compiled.diagnostics };
  return { text: dslMod.print(compiled.doc), diagnostics: compiled.diagnostics };
}

// --- Pure-browser PNG CRC32 + iTXt source embedding ---

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU32BE(target: Uint8Array, offset: number, value: number): void {
  const view = new DataView(target.buffer, target.byteOffset, target.byteLength);
  view.setUint32(offset, value >>> 0, false);
}

async function compressDeflate(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === "undefined") {
    throw new ApiError("This browser does not support PNG source embedding (CompressionStream unavailable).");
  }
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  return compressed;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export async function embedSourceInPngBlob(blob: Blob, payload: string): Promise<Blob> {
  if (utf8ByteLength(payload) > SOURCE_JSON_MAX_BYTES) {
    throw new ApiError("the embedded dg source exceeds 8 MiB; open the .dg files directly or reduce the included dependencies", 413);
  }
  const png = new Uint8Array(await blob.arrayBuffer());
  if (png.length < PNG_SIGNATURE.length || !PNG_SIGNATURE.every((b, i) => png[i] === b)) {
    throw new ApiError("Generated output is not a valid PNG.");
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const decoder = new TextDecoder("latin1");
  let iendOffset = -1;
  for (let offset = 8; offset + 12 <= png.length; ) {
    const length = view.getUint32(offset, false);
    const type = decoder.decode(png.subarray(offset + 4, offset + 8));
    if (type === "IEND") {
      iendOffset = offset;
      break;
    }
    offset += 12 + length;
  }
  if (iendOffset < 0) throw new ApiError("PNG has no end chunk");

  const header = UTF8_ENCODER.encode(`${SOURCE_KEY}\0\u0001\u0000\0\0`);
  const compressed = await compressDeflate(UTF8_ENCODER.encode(payload));
  const dataLen = header.length + compressed.length;
  const chunk = new Uint8Array(12 + dataLen);
  writeU32BE(chunk, 0, dataLen);
  chunk.set([0x69, 0x54, 0x58, 0x74], 4); // "iTXt"
  chunk.set(header, 8);
  chunk.set(compressed, 8 + header.length);
  const crc = crc32Bytes(chunk.subarray(4, 8 + dataLen));
  writeU32BE(chunk, 8 + dataLen, crc);

  const output = new Uint8Array(png.length + chunk.length);
  output.set(png.subarray(0, iendOffset), 0);
  output.set(chunk, iendOffset);
  output.set(png.subarray(iendOffset), iendOffset + chunk.length);
  if (output.length > EMBEDDED_FILE_MAX_BYTES) {
    throw new ApiError("the PNG with the dg source would be larger than 32 MiB; export it at a smaller scale", 413);
  }
  return new Blob([output as BlobPart], { type: "image/png" });
}

function loadSvgImage(svg: string, signal?: AbortSignal): Promise<{ image: HTMLImageElement; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("The operation was aborted", "AbortError"));
      return;
    }
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const image = new Image();
    image.decoding = "sync";
    const cleanup = () => {
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener("abort", onAbort);
      URL.revokeObjectURL(url);
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException("The operation was aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    image.onload = () => {
      signal?.removeEventListener("abort", onAbort);
      resolve({ image, cleanup: () => URL.revokeObjectURL(url) });
    };
    image.onerror = () => {
      cleanup();
      reject(new ApiError("Could not rasterize the SVG diagram in this browser."));
    };
    image.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.size === 0) {
          reject(new ApiError(`The browser produced an empty ${mimeType} export.`));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality,
    );
  });
}

export async function rasterizeSvgInBrowser(
  svg: string,
  options: {
    format: "png" | "jpeg";
    width: number;
    height: number;
    backgroundFill?: string;
    embedSource?: string;
  },
  signal?: AbortSignal,
): Promise<Blob> {
  throwIfAborted(signal);
  const pixelWidth = Math.max(1, Math.round(options.width));
  const pixelHeight = Math.max(1, Math.round(options.height));
  if (pixelWidth > LOCAL_EXPORT_MAX_SIDE || pixelHeight > LOCAL_EXPORT_MAX_SIDE || pixelWidth * pixelHeight > LOCAL_EXPORT_MAX_PIXELS) {
    throw new ApiError("Export dimensions exceed the browser raster safety limit.", 413);
  }
  const svgWithFonts = await injectEmbeddedFonts(svg, signal);
  throwIfAborted(signal);
  const { image, cleanup } = await loadSvgImage(svgWithFonts, signal);
  try {
    throwIfAborted(signal);
    const canvas = document.createElement("canvas");
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new ApiError("Canvas 2D rendering is not available in this browser.");
    if (options.format === "jpeg" && options.backgroundFill) {
      context.fillStyle = options.backgroundFill;
      context.fillRect(0, 0, pixelWidth, pixelHeight);
    }
    context.drawImage(image, 0, 0, pixelWidth, pixelHeight);
    const mimeType = options.format === "jpeg" ? "image/jpeg" : "image/png";
    let blob = await canvasToBlob(canvas, mimeType, options.format === "jpeg" ? JPEG_QUALITY : undefined);
    throwIfAborted(signal);
    if (options.format === "png" && options.embedSource !== undefined) {
      blob = await embedSourceInPngBlob(blob, options.embedSource);
    }
    return blob;
  } finally {
    cleanup();
  }
}

export async function pngDiagram(
  files: Files,
  entry: string,
  options: { theme: "light" | "dark"; scale?: number; docs?: boolean; format?: "png" | "jpeg" | "pdf"; source?: boolean },
  signal?: AbortSignal,
): Promise<Blob> {
  const format = options.format ?? "png";
  const checked = validateBundle(files, entry);
  const requestedScale = options.scale ?? 2;
  if (typeof requestedScale !== "number" || !(requestedScale > 0) || requestedScale > MAX_SCALE) {
    throw new ApiError(`scale must be between 0 and ${MAX_SCALE}`, 400);
  }
  const { compiled, scene } = await compileAndLayout(checked.files, checked.entry, signal);
  if (!compiled.ok || !scene) {
    throw new ApiError("fix the errors in the diagram first", 422);
  }
  const scale = options.docs ? docsScale(scene.width, scene.height) : requestedScale;
  const theme = options.theme === "dark" ? "dark" : "light";
  const embed = options.source ?? true;
  const svg = await renderSvgBrowser(
    scene,
    {
      theme,
      background: true,
      embedFonts: false,
      palette: paletteOf(compiled.doc.colors),
    },
    signal,
  );
  if (format === "pdf") return vectorPdf(svg, scene.width, scene.height, signal);
  const width = Math.ceil(scene.width * scale);
  const height = Math.ceil(scene.height * scale);
  return rasterizeSvgInBrowser(
    svg,
    {
      format,
      width,
      height,
      backgroundFill: theme === "dark" ? "#0d1117" : "#ffffff",
      ...(format === "png" && embed ? { embedSource: encodeSourcePayload(compiled) } : {}),
    },
    signal,
  );
}

export async function loadExamples(signal?: AbortSignal): Promise<Files> {
  throwIfAborted(signal);
  return { ...BUNDLED_EXAMPLES };
}

export function svgUrl(svg: string): string {
  return URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
}

export type MermaidImport = { source: string; kind: string; warnings: string[]; diagnostics: Diagnostic[] };

export async function importMermaid(mermaid: string): Promise<MermaidImport> {
  if (typeof mermaid !== "string" || utf8ByteLength(mermaid) > MAX_SOURCE_BYTES) {
    throw new ApiError("mermaid must be text under 256 KB", 400);
  }
  const mermaidMod = await import("../../../../packages/mermaid/src/index.ts");
  try {
    return mermaidMod.importMermaid(mermaid);
  } catch (error) {
    if (error instanceof mermaidMod.MermaidError) throw new ApiError(error.message, 400);
    throw error;
  }
}

export type ImportFormat = "mermaid" | "plantuml" | "drawio" | "d2";

export const IMPORT_EXTENSIONS: Record<string, ImportFormat> = {
  mmd: "mermaid",
  mermaid: "mermaid",
  puml: "plantuml",
  plantuml: "plantuml",
  pu: "plantuml",
  iuml: "plantuml",
  wsd: "plantuml",
  drawio: "drawio",
  dio: "drawio",
  xml: "drawio",
  d2: "d2",
};

export function importFormatForFile(name: string): ImportFormat | undefined {
  return IMPORT_EXTENSIONS[name.split(".").pop()?.toLowerCase() ?? ""];
}

// --- Pure-browser draw.io importer (handles plain XML and raw-deflate compressed <diagram>) ---

const DRAWIO_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeDrawioEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, code: string) => {
    if (code.startsWith("#x") || code.startsWith("#X")) {
      const value = Number.parseInt(code.slice(2), 16);
      return value <= 0x10ffff ? String.fromCodePoint(value) : match;
    }
    if (code.startsWith("#")) {
      const value = Number(code.slice(1));
      return value <= 0x10ffff ? String.fromCodePoint(value) : match;
    }
    return DRAWIO_ENTITIES[code.toLowerCase()] ?? match;
  });
}

function drawioAttributes(tag: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) {
    result.set(match[1]!, decodeDrawioEntities(match[2]!));
  }
  return result;
}

function drawioPlainLabel(html: string): string {
  return decodeDrawioEntities(
    html
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/(div|p|li)>/gi, " ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function drawioStyle(style: string): { map: Map<string, string>; shape: string } {
  const map = new Map<string, string>();
  let shape = "";
  for (const part of style.split(";")) {
    if (part === "") continue;
    const equals = part.indexOf("=");
    if (equals < 0) {
      if (shape === "") shape = part;
      map.set(part, "1");
    } else {
      map.set(part.slice(0, equals), part.slice(equals + 1));
    }
  }
  return { map, shape: map.get("shape") ?? shape };
}

async function decompressDrawio(base64: string, ImportErrorCtor: new (message: string) => Error): Promise<string> {
  if (typeof DecompressionStream === "undefined") {
    throw new ImportErrorCtor("This browser cannot decompress draw.io diagrams (DecompressionStream unavailable). Export an uncompressed XML file from draw.io.");
  }
  let binary: string;
  try {
    binary = atob(base64.trim());
  } catch {
    throw new ImportErrorCtor("could not decompress this draw.io diagram");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

  const maxOutput = DRAWIO_MAX_BYTES * 3;
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxOutput) {
        await reader.cancel().catch(() => undefined);
        throw new ImportErrorCtor(DRAWIO_TOO_LARGE);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ImportErrorCtor) throw error;
    throw new ImportErrorCtor("could not decompress this draw.io diagram");
  } finally {
    reader.releaseLock();
  }
  const inflated = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    inflated.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const encoded = new TextDecoder("latin1").decode(inflated);
  try {
    return decodeURIComponent(encoded);
  } catch {
    throw new ImportErrorCtor("could not decompress this draw.io diagram");
  }
}

const DRAWIO_AWS_ICONS: Record<string, string> = {
  lambda: "aws-lambda",
  lambda_function: "aws-lambda",
  simple_storage_service: "aws-s3",
  s3: "aws-s3",
  rds: "aws-rds",
  aurora: "aws-aurora",
  dynamodb: "aws-dynamodb",
  sqs: "aws-sqs",
  simple_queue_service: "aws-sqs",
  sns: "aws-sns",
  simple_notification_service: "aws-sns",
  api_gateway: "aws-api-gateway",
  cloudfront: "aws-cloudfront",
  ec2: "aws-ec2",
  eks: "aws-eks",
  elastic_kubernetes_service: "aws-eks",
  ecs: "aws-ecs",
  elastic_container_service: "aws-ecs",
  fargate: "aws-fargate",
  elasticache: "aws-elasticache",
  kinesis: "aws-kinesis",
  eventbridge: "aws-eventbridge",
  cognito: "aws-cognito",
  route_53: "aws-route53",
  cloudwatch: "aws-cloudwatch",
  application_load_balancer: "aws-alb",
  elastic_load_balancing: "aws-alb",
  step_functions: "aws-step-functions",
  redshift: "aws-redshift",
  bedrock: "aws-bedrock",
  sagemaker: "aws-sagemaker",
  secrets_manager: "aws-secrets-manager",
};

async function importDrawioBrowser(xml: string): Promise<MermaidImport> {
  const common = await import("../../../../packages/importers/src/common.ts");
  const notes = new common.Notes();
  let model: string;
  if (/<mxGraphModel[\s>]/.test(xml) && !/<diagram[\s>]/.test(xml)) {
    model = xml;
  } else {
    const diagrams = [...xml.matchAll(/<diagram\b([^>]*)>([\s\S]*?)<\/diagram>/g)];
    if (diagrams.length === 0) {
      if (/<mxGraphModel[\s>]/.test(xml)) model = xml;
      else throw new common.ImportError("no draw.io diagram found; expected <mxfile> or <mxGraphModel>");
    } else {
      if (diagrams.length > 1) notes.add(undefined, `only the first of ${diagrams.length} pages is imported`);
      const content = diagrams[0]![2]!.trim();
      model = content.startsWith("<") ? content : await decompressDrawio(content, common.ImportError);
    }
  }
  if (utf8ByteLength(model) > DRAWIO_MAX_BYTES) throw new common.ImportError(DRAWIO_TOO_LARGE);

  type Cell = {
    id: string;
    value: string;
    style: Map<string, string>;
    shape: string;
    vertex: boolean;
    edge: boolean;
    parent: string | undefined;
    source: string | undefined;
    target: string | undefined;
    x: number;
    y: number;
  };
  const all: Cell[] = [];
  const pattern = /<(UserObject|object)\b([^>]*)>\s*(<mxCell\b[^>]*?(?:\/>|>[\s\S]*?<\/mxCell>))\s*<\/\1>|<mxCell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mxCell>)/g;
  for (const match of model.matchAll(pattern)) {
    let attrs: Map<string, string>;
    let inner: string;
    if (match[1]) {
      const wrapper = drawioAttributes(match[2]!);
      const cellTag = /<mxCell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mxCell>)/.exec(match[3]!)!;
      attrs = drawioAttributes(cellTag[1]!);
      inner = cellTag[2] ?? "";
      attrs.set("id", wrapper.get("id") ?? attrs.get("id") ?? "");
      attrs.set("value", wrapper.get("label") ?? attrs.get("value") ?? "");
    } else {
      attrs = drawioAttributes(match[4]!);
      inner = match[5] ?? "";
    }
    const geometry = drawioAttributes(/<mxGeometry\b([^>]*)/.exec(inner)?.[1] ?? "");
    const { map, shape } = drawioStyle(attrs.get("style") ?? "");
    all.push({
      id: attrs.get("id") ?? "",
      value: drawioPlainLabel(attrs.get("value") ?? ""),
      style: map,
      shape,
      vertex: attrs.get("vertex") === "1",
      edge: attrs.get("edge") === "1",
      parent: attrs.get("parent"),
      source: attrs.get("source"),
      target: attrs.get("target"),
      x: Number(geometry.get("x") ?? 0),
      y: Number(geometry.get("y") ?? 0),
    });
  }

  const byId = new Map(all.map((cell) => [cell.id, cell]));
  const roots = new Set(all.filter((cell) => !cell.vertex && !cell.edge).map((cell) => cell.id));
  const edgeIds = new Set(all.filter((cell) => cell.edge).map((cell) => cell.id));
  const edgeLabels = new Map<string, string>();
  const vertices: Cell[] = [];
  for (const cell of all) {
    if (!cell.vertex) continue;
    if (cell.parent !== undefined && edgeIds.has(cell.parent)) {
      if (cell.value) edgeLabels.set(cell.parent, [edgeLabels.get(cell.parent), cell.value].filter(Boolean).join(" "));
      continue;
    }
    if ((cell.shape === "text" || cell.style.has("text")) && !all.some((other) => other.edge && (other.source === cell.id || other.target === cell.id))) {
      if (cell.value) notes.add(undefined, "free text is not imported", cell.value);
      continue;
    }
    vertices.push(cell);
  }
  if (vertices.length === 0) throw new common.ImportError("the draw.io diagram has no shapes");

  const isTerminal = (cell: Cell) =>
    cell.shape === "ellipse" ||
    cell.shape === "mxgraph.flowchart.terminator" ||
    cell.shape === "mxgraph.flowchart.start_1" ||
    cell.shape === "mxgraph.flowchart.start_2" ||
    (cell.style.get("rounded") === "1" && Number(cell.style.get("arcSize") ?? 0) >= 40);
  const isDecision = (cell: Cell) => cell.shape === "rhombus" || cell.shape === "mxgraph.flowchart.decision";
  const isContainer = (cell: Cell) =>
    cell.shape === "swimlane" ||
    cell.style.get("container") === "1" ||
    cell.shape === "group" ||
    cell.style.has("group") ||
    cell.shape.startsWith("mxgraph.aws4.group") ||
    (cell.style.get("grIcon") ?? "").length > 0 ||
    vertices.some((other) => other.parent === cell.id);
  const architectureType = (cell: Cell) => {
    const shape = cell.shape.toLowerCase();
    if (/cylinder|datastore|database|mxgraph\.flowchart\.database/.test(shape)) return "store";
    if (/umlactor|actor|person|user/.test(shape)) return "person";
    if (/queue|sqs/.test(shape) || /queue/.test(cell.style.get("resIcon") ?? "")) return "queue";
    if (/cloud/.test(shape) || cell.style.get("dashed") === "1") return "external";
    return "service";
  };
  const iconOf = (cell: Cell) => {
    const reference = cell.style.get("resIcon") ?? (cell.shape.startsWith("mxgraph.aws") ? cell.shape : undefined);
    if (!reference) return undefined;
    return DRAWIO_AWS_ICONS[reference.split(".").pop() ?? ""];
  };

  const flow = vertices.some((cell) => isDecision(cell) || isTerminal(cell));
  const ids = new Map<string, string>();
  const taken = new Set<string>();
  for (const cell of vertices) {
    let base = common.safeId(cell.value || cell.id);
    if (base.length > 24) base = common.safeId(cell.id);
    let id = base;
    for (let suffix = 2; taken.has(id); suffix++) id = `${base}_${suffix}`;
    taken.add(id);
    ids.set(cell.id, id);
  }

  const graph = new common.GraphBuilder();
  const absolute = (cell: Cell): { x: number; y: number } => {
    const parent = cell.parent !== undefined ? byId.get(cell.parent) : undefined;
    if (!parent || roots.has(parent.id) || !parent.vertex) return { x: cell.x, y: cell.y };
    const offset = absolute(parent);
    return { x: offset.x + cell.x, y: offset.y + cell.y };
  };
  const incoming = new Set(all.filter((cell) => cell.edge && cell.target).map((cell) => cell.target!));
  const outgoing = new Set(all.filter((cell) => cell.edge && cell.source).map((cell) => cell.source!));
  for (const cell of vertices) {
    const id = ids.get(cell.id)!;
    const parent = cell.parent !== undefined && ids.has(cell.parent) ? ids.get(cell.parent) : undefined;
    let type: string;
    if (isContainer(cell)) type = "group";
    else if (flow) type = isDecision(cell) ? "decision" : isTerminal(cell) ? (!incoming.has(cell.id) ? "start" : !outgoing.has(cell.id) ? "end" : "step") : "step";
    else type = architectureType(cell);
    const node = graph.node(id, type, cell.value || undefined, parent);
    const icon = flow ? undefined : iconOf(cell);
    if (icon && type !== "group") node.attrs = { icon };
    if (type !== "group") graph.pins.set(id, absolute(cell));
  }
  for (const cell of all) {
    if (!cell.edge) continue;
    const from = cell.source !== undefined ? ids.get(cell.source) : undefined;
    const to = cell.target !== undefined ? ids.get(cell.target) : undefined;
    if (!from || !to) {
      notes.add(undefined, "an arrow that is not connected at both ends is not imported", cell.value || cell.id);
      continue;
    }
    const reversed = cell.style.get("startArrow") !== undefined && cell.style.get("startArrow") !== "none" && cell.style.get("endArrow") === "none";
    const dashed = cell.style.get("dashed") === "1";
    const label = [cell.value, edgeLabels.get(cell.id)].filter(Boolean).join(" ") || undefined;
    graph.edge(reversed ? to : from, reversed ? from : to, dashed ? "-->" : "->", label);
  }
  if (all.some((cell) => cell.style.has("fillColor") || cell.style.has("strokeColor"))) {
    notes.add(undefined, "colours and styles are not imported");
  }
  return common.finish(flow ? "flow" : "architecture", undefined, graph.lines(), notes);
}

const VALID_IMPORT_FORMATS: readonly ImportFormat[] = ["mermaid", "plantuml", "drawio", "d2"];

export async function importDiagram(text: string, format?: ImportFormat): Promise<MermaidImport & { format: ImportFormat }> {
  if (typeof text !== "string" || utf8ByteLength(text) > MAX_IMPORT_BYTES) {
    throw new ApiError("text must be under 2 MB", 400);
  }
  if (format !== undefined && !VALID_IMPORT_FORMATS.includes(format)) {
    throw new ApiError(`format must be one of ${VALID_IMPORT_FORMATS.join(", ")}`, 400);
  }
  const [common, d2Mod, plantumlMod, mermaidMod] = await Promise.all([
    import("../../../../packages/importers/src/common.ts"),
    import("../../../../packages/importers/src/d2.ts"),
    import("../../../../packages/importers/src/plantuml.ts"),
    import("../../../../packages/mermaid/src/index.ts"),
  ]);
  const trimmed = text.trimStart();
  const chosen: ImportFormat = format ?? (
    /^@start\w+/m.test(text) ? "plantuml" :
    /^<(\?xml|mxfile|mxGraphModel)/.test(trimmed) || /<mxGraphModel[\s>]/.test(trimmed.slice(0, 2000)) ? "drawio" :
    d2Mod.looksLikeD2(text) ? "d2" :
    "mermaid"
  );
  try {
    if (chosen === "plantuml") return { ...plantumlMod.importPlantUml(text), format: chosen };
    if (chosen === "drawio") return { ...(await importDrawioBrowser(text)), format: chosen };
    if (chosen === "d2") return { ...d2Mod.importD2(text), format: chosen };
    return { ...mermaidMod.importMermaid(text), format: chosen };
  } catch (error) {
    if (error instanceof common.ImportError || error instanceof mermaidMod.MermaidError) {
      throw new ApiError(error.message, 400);
    }
    throw error;
  }
}

export async function mermaidExport(files: Files, entry: string): Promise<{ ok: boolean; mermaid?: string; warnings: string[]; diagnostics: Diagnostic[] }> {
  const checked = validateBundle(files, entry);
  const [mermaidMod, layoutMod, workspaceMod] = await Promise.all([
    import("../../../../packages/mermaid/src/index.ts"),
    import("../../../../packages/layout/src/index.ts"),
    import("../../../../packages/core/src/workspace.ts"),
  ]);
  const compiled = workspaceMod.compile(checked.files, checked.entry);
  if (!compiled.ok) return { ok: false, warnings: [], diagnostics: compiled.diagnostics };
  try {
    const { doc, used } = compiled;
    const result = doc.kind === "deployment" || (used.nodes.length === 0 && !doc.view?.show && !doc.view?.hide)
      ? mermaidMod.exportMermaid(doc)
      : (() => {
          const { nodes, edges } = layoutMod.visibleGraph(doc, used);
          return mermaidMod.exportMermaid({ ...doc, nodes, edges, uses: [] });
        })();
    return { ok: true, mermaid: result.mermaid, warnings: result.warnings, diagnostics: compiled.diagnostics };
  } catch (error) {
    if (error instanceof mermaidMod.MermaidError) throw new ApiError(error.message, 400);
    throw error;
  }
}

// --- Pure-browser preset export planning, quality reporting, and layout optimization ---

export type LocalPresetExportPlan = {
  canvasWidth: number;
  canvasHeight: number;
  contentWidth: number;
  contentHeight: number;
  contentScale: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  requestedScale: number;
  outputWidth: number;
  outputHeight: number;
  downscaled: boolean;
  warnings: string[];
};

function fitsRasterBudget(width: number, height: number, scale: number, maxPixels: number, maxSide: number): boolean {
  const pixelWidth = Math.ceil(width * scale);
  const pixelHeight = Math.ceil(height * scale);
  return pixelWidth > 0 && pixelHeight > 0 && pixelWidth <= maxSide && pixelHeight <= maxSide && pixelWidth * pixelHeight <= maxPixels;
}

function boundedRasterScale(width: number, height: number, requested: number, maxPixels: number, maxSide: number): number {
  if (![width, height, requested, maxPixels, maxSide].every(finitePositive)) {
    throw new Error("export dimensions are outside the supported range");
  }
  if (fitsRasterBudget(width, height, requested, maxPixels, maxSide)) return requested;
  let low = Math.max(1 / width, 1 / height);
  let high = requested;
  if (!fitsRasterBudget(width, height, low, maxPixels, maxSide)) {
    throw new Error("the export canvas cannot fit within the raster safety limit");
  }
  for (let index = 0; index < 64; index += 1) {
    const middle = (low + high) / 2;
    if (fitsRasterBudget(width, height, middle, maxPixels, maxSide)) low = middle;
    else high = middle;
  }
  let scale = low * (1 - Number.EPSILON * 8);
  while (!fitsRasterBudget(width, height, scale, maxPixels, maxSide)) scale *= 1 - 1e-12;
  if (!finitePositive(scale)) throw new Error("the export canvas cannot fit within the raster safety limit");
  return scale;
}

export async function planPresetExportLocal(scene: Scene, settings: ExportSettings): Promise<LocalPresetExportPlan> {
  const { smallestTextPoints } = await import("../../../../packages/core/src/text-metrics.ts");
  if (![scene.width, scene.height].every(finitePositive)) throw new Error("diagram dimensions are outside the supported range");
  const { margins, preset, format } = settings;
  if (!Object.values(margins).every((value) => Number.isFinite(value) && value >= 0)) {
    throw new Error("export margins must be finite and non-negative");
  }

  const raw = preset.id === "raw";
  const pageWidth = raw ? scene.width : (settings.targetWidth ?? scene.width + margins.left + margins.right);
  const availableWidth = raw ? scene.width : pageWidth - margins.left - margins.right;
  const availableHeight = settings.targetHeight === undefined
    ? Number.POSITIVE_INFINITY
    : settings.targetHeight - margins.top - margins.bottom;
  if (![pageWidth, availableWidth].every(finitePositive) || (Number.isFinite(availableHeight) && !finitePositive(availableHeight))) {
    throw new Error("export margins leave no usable content area");
  }

  const contentScale = raw ? 1 : Math.min(1, availableWidth / scene.width, availableHeight / scene.height);
  const contentWidth = scene.width * contentScale;
  const contentHeight = scene.height * contentScale;
  const canvasWidth = Math.round((raw ? scene.width : pageWidth) * 100) / 100;
  const canvasHeight = Math.round((raw ? scene.height : settings.targetHeight ?? (margins.top + contentHeight + margins.bottom)) * 100) / 100;
  const offsetX = raw ? 0 : margins.left + (availableWidth - contentWidth) / 2;
  const offsetY = raw ? 0 : margins.top + (Number.isFinite(availableHeight) ? (availableHeight - contentHeight) / 2 : 0);
  if (![canvasWidth, canvasHeight, contentWidth, contentHeight, contentScale, offsetX, offsetY].every(Number.isFinite) || !finitePositive(canvasWidth) || !finitePositive(canvasHeight) || !finitePositive(contentWidth) || !finitePositive(contentHeight)) {
    throw new Error("export dimensions are outside the supported range");
  }

  const raster = format === "png" || format === "jpeg";
  const requestedScale = raster ? preset.density : 1;
  const maxPixels = Math.min(LOCAL_EXPORT_MAX_PIXELS, preset.maxPixels ?? Number.POSITIVE_INFINITY);
  const maxSide = LOCAL_EXPORT_MAX_SIDE;
  const scale = raster ? boundedRasterScale(canvasWidth, canvasHeight, requestedScale, maxPixels, maxSide) : 1;
  const outputWidth = raster ? Math.ceil(canvasWidth * scale) : canvasWidth;
  const outputHeight = raster ? Math.ceil(canvasHeight * scale) : canvasHeight;
  const downscaled = raster && scale < requestedScale;
  const warnings: string[] = [];
  if (downscaled) {
    warnings.push(`local raster safety limit (${maxPixels} pixels and ${maxSide}px per side) reduces canvas density from ${requestedScale.toFixed(2)} to ${scale.toFixed(4)} (${outputWidth}×${outputHeight}px)`);
  }

  const smallest = smallestTextPoints(scene, { width: availableWidth, ...(Number.isFinite(availableHeight) ? { height: availableHeight } : {}) });
  if (smallest !== undefined && smallest < preset.minTextSize) {
    warnings.push(`smallest text is ${smallest} pt at ${preset.name} placement (aim for ${preset.minTextSize} pt or more)`);
  }
  const aspect = Math.max(canvasWidth, canvasHeight) / Math.min(canvasWidth, canvasHeight);
  if (aspect > 5) warnings.push(`export canvas is ${aspect.toFixed(1)}:1, a thin strip; consider splitting it`);
  if (format === "jpeg" && settings.source) warnings.push("JPEG cannot preserve editable dg source; no source is embedded");
  if (format === "jpeg" && !settings.background) warnings.push("JPEG cannot preserve transparency; the raster output is opaque");
  if (format !== "svg" && format !== "png") {
    warnings.push(`the fonts option is not applicable to ${format.toUpperCase()}; raster output uses the bundled Inter fonts`);
  }
  warnings.push("Placement is deterministic; no legibility or host-insertion guarantee is implied");

  return {
    canvasWidth,
    canvasHeight,
    contentWidth: availableWidth,
    contentHeight: Number.isFinite(availableHeight) ? availableHeight : contentHeight,
    contentScale,
    offsetX,
    offsetY,
    scale,
    requestedScale,
    outputWidth,
    outputHeight,
    downscaled,
    warnings,
  };
}

export type LocalQualityTarget = "raw" | "docs" | "slides" | "a4" | "letter" | "confluence" | "notion" | "github";
export type LocalQualityCategory =
  | "collision"
  | "clipped-label"
  | "crossing"
  | "whitespace"
  | "font-size"
  | "density"
  | "contrast"
  | "aspect-ratio"
  | "page-fitting";

export type LocalQualityFinding = {
  severity: "error" | "warning" | "info";
  category: LocalQualityCategory;
  message: string;
  suggestion: string;
  bbox?: { x: number; y: number; width: number; height: number };
  ids?: string[];
};

export type LocalQualityReport = {
  ok: boolean;
  score: number;
  findings: LocalQualityFinding[];
  summary: { errors: number; warnings: number; info: number };
  target: { name: LocalQualityTarget; width: number; height?: number };
  readability: { smallestTextAtPageWidth: number; aspect: number };
};

export function qualityTargetForPreset(preset: ExportPreset): LocalQualityTarget {
  if (preset.id === "raw") return "raw";
  if (preset.id.startsWith("github")) return "github";
  if (preset.id.startsWith("confluence")) return "confluence";
  if (preset.id.startsWith("notion")) return "notion";
  if (preset.id.startsWith("slides")) return "slides";
  if (preset.id.startsWith("letter")) return "letter";
  if (preset.id.startsWith("a4")) return "a4";
  return "docs";
}

function areaOf(a: Bounds, b: Bounds): number {
  const width = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const height = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return width > 0 && height > 0 ? width * height : 0;
}

function boxFromBounds(b: Bounds): { x: number; y: number; width: number; height: number } {
  return { x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY };
}

function hexToRgb(hex: string): [number, number, number] {
  const digits = hex.replace(/^#/, "").toLowerCase();
  const norm = digits.length === 3 ? `${digits[0]!.repeat(2)}${digits[1]!.repeat(2)}${digits[2]!.repeat(2)}` : digits;
  return [parseInt(norm.slice(0, 2), 16), parseInt(norm.slice(2, 4), 16), parseInt(norm.slice(4, 6), 16)];
}

function contrastRatio(a: string, b: string): number {
  const lum = ([r, g, bl]: [number, number, number]) => {
    const ch = (v: number) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(bl);
  };
  const l1 = lum(hexToRgb(a));
  const l2 = lum(hexToRgb(b));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const BOX_ROLES = new Set(["node", "record", "c4", "member", "topic", "participant"]);
const EDGE_ROLES = new Set(["edge"]);
const INTERNAL_LABEL_ROLES = new Set([
  "node-label", "node-caption", "group-label", "state-label", "record-title", "record-stereotype",
  "record-field", "record-type", "record-key", "record-rule", "topic-label", "member-name",
  "member-role", "quadrant-label", "point-label", "stage-label", "set-label", "region-label", "connector-label",
]);

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function lineSegments(line: LineItem): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (let i = 1; i < line.points.length; i++) out.push([line.points[i - 1]!, line.points[i]!]);
  return out;
}

function segmentCrossesBox(a: Point, b: Point, box: Bounds): boolean {
  let start = 0;
  let end = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clips: [number, number][] = [[-dx, a.x - box.minX], [dx, box.maxX - a.x], [-dy, a.y - box.minY], [dy, box.maxY - a.y]];
  for (const [p, q] of clips) {
    if (p === 0) { if (q <= 0) return false; continue; }
    const t = q / p;
    if (p < 0) start = Math.max(start, t);
    else end = Math.min(end, t);
    if (start >= end) return false;
  }
  return end - start > 1e-6;
}

function segmentIntersection(a: Point, b: Point, c: Point, d: Point): Point | undefined {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (!((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) || !((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return undefined;
  const den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (den === 0) return undefined;
  return {
    x: ((a.x * b.y - a.y * b.x) * (c.x - d.x) - (a.x - b.x) * (c.x * d.y - c.y * d.x)) / den,
    y: ((a.x * b.y - a.y * b.x) * (c.y - d.y) - (a.y - b.y) * (c.x * d.y - c.y * d.x)) / den,
  };
}

export async function qualityReportLocal(
  scene: Scene,
  colors: PaletteSpec | undefined,
  options: {
    target?: LocalQualityTarget;
    targetWidth?: number;
    targetHeight?: number;
    minFont?: number;
    theme?: "light" | "dark" | "both";
  } = {},
): Promise<LocalQualityReport> {
  const [layoutMod, renderMod, readabilityMod, metricsMod] = await Promise.all([
    import("../../../../packages/layout/src/index.ts"),
    import("@dg/render"),
    import("../../../../packages/core/src/readability.ts"),
    import("../../../../packages/core/src/text-metrics.ts"),
  ]);
  const targetName = options.target ?? "docs";
  const defaultTargets: Record<Exclude<LocalQualityTarget, "raw">, { width: number; height?: number }> = {
    docs: { width: DOCS_PAGE_WIDTH_PX },
    slides: { width: 960, height: 540 },
    a4: { width: 794 - 144, height: 1123 - 144 },
    letter: { width: 816 - 144, height: 1056 - 144 },
    confluence: { width: 760 },
    notion: { width: 708 },
    github: { width: 860 },
  };
  const target = targetName === "raw" ? { width: scene.width, height: scene.height } : defaultTargets[targetName];
  const targetWidth = options.targetWidth ?? target.width;
  const targetHeight = options.targetHeight ?? target.height;
  const minFont = options.minFont ?? 7;
  const theme = options.theme ?? "both";
  const handles: readonly Handle[] = scene.handles ?? [];
  const findings: LocalQualityFinding[] = [];

  const boxes = scene.items.filter((item): item is ShapeItem => item.kind === "shape" && BOX_ROLES.has(item.role));
  const boxBounds = boxes.map((box) => ({ box, bounds: layoutMod.itemBounds(box) }));
  const findHandles = (b: Bounds) => handles.filter((h) => areaOf(b, { minX: h.x, minY: h.y, maxX: h.x + h.width, maxY: h.y + (h.frameHeight ?? h.height) }) > 4);

  for (let i = 0; i < boxBounds.length; i++) {
    for (let j = i + 1; j < boxBounds.length; j++) {
      const overlap = areaOf(boxBounds[i]!.bounds, boxBounds[j]!.bounds);
      if (overlap > 4) {
        const ob = {
          minX: Math.max(boxBounds[i]!.bounds.minX, boxBounds[j]!.bounds.minX),
          minY: Math.max(boxBounds[i]!.bounds.minY, boxBounds[j]!.bounds.minY),
          maxX: Math.min(boxBounds[i]!.bounds.maxX, boxBounds[j]!.bounds.maxX),
          maxY: Math.min(boxBounds[i]!.bounds.maxY, boxBounds[j]!.bounds.maxY),
        };
        const ids = findHandles(ob).map((h) => h.id);
        findings.push({
          severity: "error",
          category: "collision",
          message: `nodes overlap (${Math.round(overlap)} px²)`,
          suggestion: "move or remove a pin, split the diagram, or choose direction down",
          bbox: boxFromBounds(ob),
          ...(ids.length > 0 ? { ids } : {}),
        });
      }
    }
  }

  const texts = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role !== "title");
  const textBounds = texts.map((text) => ({ text, bounds: layoutMod.itemBounds(text) }));
  for (const { bounds } of boxBounds) {
    for (const { text, bounds: tb } of textBounds) {
      const isInternal = INTERNAL_LABEL_ROLES.has(text.role) && text.x >= bounds.minX && text.x <= bounds.maxX && text.y >= bounds.minY && text.y <= bounds.maxY;
      if (isInternal) continue;
      if (areaOf(bounds, tb) > 30) {
        findings.push({
          severity: "warning",
          category: "collision",
          message: `label "${text.lines.join(" ")}" overlaps a node`,
          suggestion: "shorten the label or move the node",
          ids: [...new Set([...findHandles(bounds).map((h) => h.id), ...(text.owner ? [text.owner] : [])])],
        });
      }
    }
  }
  for (let i = 0; i < textBounds.length; i++) {
    for (let j = i + 1; j < textBounds.length; j++) {
      if (areaOf(textBounds[i]!.bounds, textBounds[j]!.bounds) > 30) {
        findings.push({
          severity: "warning",
          category: "collision",
          message: `labels "${textBounds[i]!.text.lines.join(" ")}" and "${textBounds[j]!.text.lines.join(" ")}" overlap`,
          suggestion: "shorten labels or move the connected nodes",
        });
      }
    }
  }
  for (const { text, bounds } of textBounds) {
    if (bounds.minX < -0.5 || bounds.minY < -0.5 || bounds.maxX > scene.width + 0.5 || bounds.maxY > scene.height + 0.5) {
      findings.push({
        severity: "error",
        category: "clipped-label",
        message: `label "${text.lines.join(" ")}" is clipped by the scene edge`,
        suggestion: "add margin, shorten the label, or adjust layout",
        bbox: boxFromBounds(bounds),
        ...(text.owner ? { ids: [text.owner] } : {}),
      });
    }
  }

  const lines = scene.items.filter((item): item is LineItem => item.kind === "line" && EDGE_ROLES.has(item.role) && !item.curve);
  let crossingCount = 0;
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      for (const [a, b] of lineSegments(lines[i]!)) {
        for (const [c, d] of lineSegments(lines[j]!)) {
          const point = segmentIntersection(a, b, c, d);
          if (point) {
            findings.push({
              severity: crossingCount === 0 ? "info" : "warning",
              category: "crossing",
              message: "edge crossing",
              suggestion: "reorder declarations or switch direction to untangle edges",
              bbox: { x: point.x - 4, y: point.y - 4, width: 8, height: 8 },
            });
            crossingCount += 1;
          }
        }
      }
    }
  }
  for (const line of lines) {
    const first = line.points[0]!;
    const last = line.points.at(-1)!;
    for (const { bounds } of boxBounds) {
      const inside = (p: Point) => p.x > bounds.minX && p.x < bounds.maxX && p.y > bounds.minY && p.y < bounds.maxY;
      if (inside(first) || inside(last)) continue;
      const core = { minX: bounds.minX + 4, minY: bounds.minY + 4, maxX: bounds.maxX - 4, maxY: bounds.maxY - 4 };
      if (lineSegments(line).some(([a, b]) => segmentCrossesBox(a, b, core))) {
        findings.push({
          severity: "warning",
          category: "collision",
          message: "edge passes through a node",
          suggestion: "try the other direction or pin the node out of the way",
        });
      }
    }
  }

  const atTarget = metricsMod.smallestTextPoints(scene, { width: targetWidth, height: targetHeight });
  if (atTarget !== undefined && atTarget < minFont) {
    const placement = targetHeight === undefined ? `target width ${targetWidth}px` : `target ${targetWidth}×${targetHeight}px`;
    findings.push({
      severity: atTarget < 4 ? "error" : "warning",
      category: "font-size",
      message: `smallest text is ${atTarget} pt at ${placement} (aim for ${minFont} pt or more)`,
      suggestion: "shorten labels, switch direction, or split the diagram",
    });
  }

  const aspect = Math.max(scene.width, scene.height) / Math.max(1, Math.min(scene.width, scene.height));
  if (aspect > 5) {
    findings.push({
      severity: "warning",
      category: "aspect-ratio",
      message: `diagram is ${aspect.toFixed(1)}:1, a thin strip on a page`,
      suggestion: "switch direction or split into views",
    });
  }

  if (scene.width > targetWidth + 0.5) {
    findings.push({
      severity: "warning",
      category: "page-fitting",
      message: `diagram is ${scene.width}px wide, wider than target ${targetWidth}px`,
      suggestion: "the diagram will be scaled down; check that text remains readable",
    });
  }
  if (targetHeight !== undefined && scene.height > targetHeight + 0.5) {
    findings.push({
      severity: "warning",
      category: "page-fitting",
      message: `diagram is ${scene.height}px tall, taller than target ${targetHeight}px`,
      suggestion: "the diagram will be scaled down or paginated",
    });
  }

  if (colors !== undefined) {
    const palettes: { name: string; palette: Palette }[] = [];
    if (theme === "light" || theme === "both") palettes.push({ name: "light", palette: renderMod.applyPalette(renderMod.LIGHT, paletteOf(colors)) });
    if (theme === "dark" || theme === "both") palettes.push({ name: "dark", palette: renderMod.applyPalette(renderMod.DARK, paletteOf(colors)) });
    for (const { name, palette } of palettes) {
      const pairs = [
        { label: "text on background", fg: palette.text, bg: palette.background },
        { label: "node label on node fill", fg: palette.text, bg: palette.nodeFill },
        { label: "note text on note fill", fg: palette.text, bg: palette.noteFill },
      ];
      for (const pair of pairs) {
        const ratio = contrastRatio(pair.fg, pair.bg);
        if (ratio < 4.5) {
          findings.push({
            severity: ratio < 3 ? "error" : "warning",
            category: "contrast",
            message: `${pair.label} contrast is ${ratio.toFixed(1)}:1 under ${name} theme (WCAG AA target 4.5:1)`,
            suggestion: "choose darker text, lighter fills, or rely on the default theme colors",
          });
        }
      }
    }
  }

  const summary = {
    errors: findings.filter((f) => f.severity === "error").length,
    warnings: findings.filter((f) => f.severity === "warning").length,
    info: findings.filter((f) => f.severity === "info").length,
  };
  const penalty = findings.reduce((sum, f) => sum + (f.severity === "error" ? 12 : f.severity === "warning" ? 4 : 1), 0);
  const readable = readabilityMod.readability(scene);
  return {
    ok: summary.errors === 0,
    score: Math.max(0, Math.round(100 - readable.penalty - penalty)),
    findings,
    summary,
    target: { name: targetName, width: targetWidth, ...(targetHeight === undefined ? {} : { height: targetHeight }) },
    readability: { smallestTextAtPageWidth: readable.smallestTextAtPageWidth, aspect: readable.aspect },
  };
}

/** Convert renderer-owned SVG only, with fonts from the local build. */
export async function vectorPdf(svg: string, width: number, height: number, signal?: AbortSignal): Promise<Blob> {
  const [{ jsPDF }, { svg2pdf }, fonts] = await Promise.all([
    import("jspdf"), import("svg2pdf.js"), provisionBrowserFonts(signal),
  ]);
  throwIfAborted(signal);
  const scale = Math.min(0.75, 14400 / Math.max(width, height));
  const w = width * scale, h = height * scale;
  const doc = new jsPDF({ unit: "pt", orientation: w > h ? "landscape" : "portrait",
    format: [w, h], compress: true, putOnlyUsedFonts: true });
  for (const weight of ["regular", "semibold"] as const) {
    const file = weight + ".ttf";
    doc.addFileToVFS(file, arrayBufferToBase64(fonts[weight]));
    doc.addFont(file, "Inter", weight === "regular" ? "normal" : "bold");
  }
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  if (!(root instanceof SVGSVGElement)) throw new ApiError("Could not prepare the diagram for PDF.");
  for (const text of root.querySelectorAll("text")) {
    text.style.fontFamily = "Inter";
    text.style.fontWeight = Number(text.getAttribute("font-weight")) >= 600 ? "bold" : "normal";
  }
  await svg2pdf(root, doc, { width: w, height: h });
  throwIfAborted(signal);
  return doc.output("blob");
}
