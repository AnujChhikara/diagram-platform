import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compile, docsScale, layout, paletteOf, PresetExportLimitError, renderPresetFile, sourcePayload, toJpeg, toPdf, toPng } from "@dg/core";
import { ExportPreviewLimitError, prepareExport, type ExportPreviewResult } from "@dg/api";
import type { PngRequest, RenderResponse } from "@dg/api";

export { BadRequest, CONTENT_TYPES, ExportPreviewLimitError, MAX_OPTIMIZE_BODY_BYTES, OptimizeLimitError, formatSource, importAny, importFromMermaid, mermaidFor, optimizeRequest, previewExport, readExportPreviewRequest, readPngRequest, readRenderRequest, render } from "@dg/api";

export type LocalPresetFile = { bytes: Buffer; contentType: string; filename: string; warnings: string[] };
export type LocalPresetFileResult = LocalPresetFile | Extract<ExportPreviewResult, { ok: false }>;

function attachmentName(entry: string, extension: string): string {
  const leaf = entry.split(/[\\/]/).at(-1) ?? "diagram";
  const stem = leaf.replace(/\.dg$/i, "").normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 72) || "diagram";
  return `${stem}.${extension}`;
}

export async function createLocalPresetFile(body: unknown): Promise<LocalPresetFileResult> {
  const prepared = await prepareExport(body, "local");
  if (!prepared.ok) return prepared.response;
  try {
    const file = await renderPresetFile(prepared.compiled, prepared.scene, prepared.request.settings, prepared.plan);
    return { bytes: file.bytes, contentType: file.contentType, filename: attachmentName(prepared.request.entry, file.extension), warnings: file.warnings };
  } catch (error) {
    if (error instanceof PresetExportLimitError) throw new ExportPreviewLimitError(error.message);
    throw error;
  }
}

export async function renderPng(request: PngRequest): Promise<Buffer | RenderResponse> {
  const compiled = compile(request.files, request.entry);
  if (!compiled.ok) return { ok: false, kind: compiled.doc.kind, diagnostics: compiled.diagnostics };
  const scene = await layout(compiled);
  const scale = request.docs ? docsScale(scene.width, scene.height) : (request.scale ?? 2);
  const theme = request.theme === "dark" ? "dark" : "light";
  const embed = request.source ?? true;
  const colours = paletteOf(compiled.doc.colors);
  if (request.format === "pdf") return toPdf(scene, theme, embed ? compiled.sources : undefined, colours);
  if (request.format === "jpeg") return toJpeg(scene, theme, scale, colours);
  return toPng(scene, theme, scale, embed ? sourcePayload(compiled) : undefined, colours);
}

export function loadExamples(directory: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(directory).filter((file) => file.endsWith(".dg")).sort()) {
    files[name] = readFileSync(join(directory, name), "utf8");
  }
  return files;
}
