import { canTurn, layoutDirection, compile, layout, layoutNotes, paletteOf, sourcePayload, toMermaid, toSvg, type Files } from "@dg/core/portable";
import { print, type Diagnostic } from "@dg/dsl";
import { MermaidError, importMermaid, type MermaidImport } from "@dg/mermaid";
import { IMPORT_FORMATS, ImportError, importDiagram, type ImportFormat, type ImportResult } from "@dg/importers";

export const MAX_FILES = 64;
export const MAX_SOURCE_BYTES = 256 * 1024;
export const MAX_SCALE = 6;
const UTF8_ENCODER = new TextEncoder();

function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).byteLength;
}

export type Theme = "auto" | "light" | "dark";

export type RenderRequest = { files: Files; entry: string; theme?: Theme; background?: boolean; source?: boolean; fonts?: boolean };

export type RenderResponse = {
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

export type NodeHandle = { id: string; label: string; x: number; y: number; width: number; height: number; group: boolean; pinned: boolean; pin: { x: number; y: number } };

export const FILE_FORMATS = ["png", "jpeg", "pdf"] as const;

export type FileFormat = (typeof FILE_FORMATS)[number];

export type PngRequest = RenderRequest & { scale?: number; docs?: boolean; format?: FileFormat };

export const CONTENT_TYPES: Record<FileFormat, string> = { png: "image/png", jpeg: "image/jpeg", pdf: "application/pdf" };

export class BadRequest extends Error {}

export function readRenderRequest(body: unknown): RenderRequest {
  if (typeof body !== "object" || body === null) throw new BadRequest("expected a JSON object");
  const { files, entry, theme, background, source, fonts } = body as Record<string, unknown>;
  if (typeof files !== "object" || files === null || Array.isArray(files)) throw new BadRequest("files must be an object");
  const entries = Object.entries(files);
  if (entries.length > MAX_FILES) throw new BadRequest(`at most ${MAX_FILES} files`);
  for (const [name, source] of entries) {
    if (typeof source !== "string") throw new BadRequest(`file ${name} must be a string`);
    if (utf8ByteLength(source) > MAX_SOURCE_BYTES) throw new BadRequest(`file ${name} is too large`);
  }
  if (typeof entry !== "string" || !Object.hasOwn(files, entry)) throw new BadRequest("entry must name one of the files");
  if (theme !== undefined && theme !== "auto" && theme !== "light" && theme !== "dark") throw new BadRequest("unknown theme");
  if (background !== undefined && typeof background !== "boolean") throw new BadRequest("background must be true or false");
  if (source !== undefined && typeof source !== "boolean") throw new BadRequest("source must be true or false");
  if (fonts !== undefined && typeof fonts !== "boolean") throw new BadRequest("fonts must be true or false");
  const request: RenderRequest = { files: files as Files, entry };
  if (theme !== undefined) request.theme = theme;
  if (background !== undefined) request.background = background;
  if (source !== undefined) request.source = source;
  if (fonts !== undefined) request.fonts = fonts;
  return request;
}

export function readPngRequest(body: unknown): PngRequest {
  const request: PngRequest = readRenderRequest(body);
  const { scale, docs, format } = body as Record<string, unknown>;
  if (format !== undefined) {
    if (!(FILE_FORMATS as readonly unknown[]).includes(format)) throw new BadRequest(`format must be one of ${FILE_FORMATS.join(", ")}`);
    request.format = format as FileFormat;
  }
  if (scale !== undefined) {
    if (typeof scale !== "number" || !(scale > 0) || scale > MAX_SCALE) throw new BadRequest(`scale must be between 0 and ${MAX_SCALE}`);
    request.scale = scale;
  }
  if (docs !== undefined) request.docs = docs === true;
  return request;
}

export async function render(request: RenderRequest): Promise<RenderResponse> {
  const compiled = compile(request.files, request.entry);
  const response: RenderResponse = { ok: compiled.ok, kind: compiled.doc.kind, diagnostics: compiled.diagnostics };
  if (compiled.doc.title !== undefined) response.title = compiled.doc.title;
  if (!compiled.ok) return response;
  const scene = await layout(compiled);
  const svg = toSvg(scene, request.theme ?? "auto", { background: request.background ?? true, embedFonts: request.fonts ?? false, palette: paletteOf(compiled.doc.colors), ...(request.source ? { metadata: sourcePayload(compiled) } : {}) });
  const result: RenderResponse = { ...response, svg, width: scene.width, height: scene.height, notes: layoutNotes(scene, canTurn(compiled), undefined, layoutDirection(compiled)) };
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

export function formatSource(body: unknown): { text?: string; diagnostics: Diagnostic[] } {
  const request = readRenderRequest(body);
  const compiled = compile(request.files, request.entry);
  if (!compiled.ok) return { diagnostics: compiled.diagnostics };
  return { text: print(compiled.doc), diagnostics: compiled.diagnostics };
}

export function importFromMermaid(body: unknown): MermaidImport {
  if (typeof body !== "object" || body === null) throw new BadRequest("expected a JSON object");
  const { mermaid } = body as Record<string, unknown>;
  if (typeof mermaid !== "string" || utf8ByteLength(mermaid) > MAX_SOURCE_BYTES) throw new BadRequest("mermaid must be text under 256 KB");
  try {
    return importMermaid(mermaid);
  } catch (error) {
    if (error instanceof MermaidError) throw new BadRequest(error.message);
    throw error;
  }
}

export function mermaidFor(body: unknown): { ok: boolean; mermaid?: string; warnings: string[]; diagnostics: Diagnostic[] } {
  const request = readRenderRequest(body);
  const compiled = compile(request.files, request.entry);
  if (!compiled.ok) return { ok: false, warnings: [], diagnostics: compiled.diagnostics };
  try {
    const result = toMermaid(compiled);
    return { ok: true, mermaid: result.mermaid, warnings: result.warnings, diagnostics: compiled.diagnostics };
  } catch(error){if(error instanceof MermaidError)throw new BadRequest(error.message);throw error;}
}

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export { MAX_OPTIMIZE_BODY_BYTES, MAX_OPTIMIZE_RECORD_FIELDS, MAX_OPTIMIZE_SOURCE_BYTES, OPTIMIZE_LIMITS, OptimizeLimitError, optimizeFiles, optimizeRequest, readOptimizeRequest, type OptimizeOutcome, type OptimizeQualitySummary, type OptimizeReport, type OptimizeRequest } from "./optimize.ts";
export { ExportPreviewLimitError, prepareExport, presetExportAvailable, previewExport, readExportPreviewRequest, type PreparedExport, type ExportPreviewFormatCapability, type ExportPreviewBase, type ExportPreviewResult, type ExportPreviewRuntime } from "./export-preview.ts";

export function importAny(body: unknown): ImportResult & { format: ImportFormat } {
  if (typeof body !== "object" || body === null) throw new BadRequest("expected a JSON object");
  const { text, format } = body as Record<string, unknown>;
  if (typeof text !== "string" || utf8ByteLength(text) > MAX_IMPORT_BYTES) throw new BadRequest("text must be under 2 MB");
  if (format !== undefined && !(IMPORT_FORMATS as readonly unknown[]).includes(format)) throw new BadRequest(`format must be one of ${IMPORT_FORMATS.join(", ")}`);
  try {
    return importDiagram(text, format as ImportFormat | undefined);
  } catch (error) {
    if (error instanceof ImportError || error instanceof MermaidError) throw new BadRequest(error.message);
    throw error;
  }
}
