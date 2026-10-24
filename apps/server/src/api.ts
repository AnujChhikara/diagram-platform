import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compile, docsScale, layout, paletteOf, sourcePayload, toJpeg, toPdf, toPng } from "@dg/core";
import type { PngRequest, RenderResponse } from "@dg/api";

export { BadRequest, CONTENT_TYPES, ExportPreviewLimitError, formatSource, importAny, importFromMermaid, mermaidFor, previewExport, readExportPreviewRequest, readPngRequest, readRenderRequest, render } from "@dg/api";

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
