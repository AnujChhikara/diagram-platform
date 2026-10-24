import type { ExportPreviewResult } from "@dg/api";
import type { ExportFormat } from "@dg/core/presets";
import type { Files } from "../../shared/api.ts";

export type PresetExportPayload = {
  files: Files;
  entry: string;
  preset: string;
  format: ExportFormat;
  theme: "auto" | "light" | "dark";
  background: boolean;
  source: boolean;
  fonts: boolean;
};

export class ExportClientError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

async function post(path: string, payload: PresetExportPayload, signal?: AbortSignal): Promise<Response> {
  return fetch(path, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "content-type": "application/json", accept: path.endsWith("preview") ? "application/json" : "application/octet-stream" },
    body: JSON.stringify(payload),
    signal,
  });
}

async function responseError(response: Response): Promise<ExportClientError> {
  const body = await response.json().catch(() => undefined) as { error?: unknown } | undefined;
  const message = typeof body?.error === "string" ? body.error : `Export request failed (${response.status})`;
  return new ExportClientError(message, response.status);
}

/** Request the API's typed, no-store estimate for this exact source bundle and settings. */
export async function requestExportPreview(payload: PresetExportPayload, signal?: AbortSignal): Promise<ExportPreviewResult> {
  const response = await post("/api/export-preview", payload, signal);
  if (!response.ok && response.status !== 422) throw await responseError(response);
  return await response.json() as ExportPreviewResult;
}

const MIME_TYPES: Record<ExportFormat, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpeg: "image/jpeg",
  pdf: "application/pdf",
};

function safeFilename(header: string | null, fallback: string, format: ExportFormat): string {
  const extended = header?.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1]?.trim();
  const quoted = header?.match(/filename\s*=\s*"((?:\\.|[^"])*)"/i)?.[1];
  const plain = header?.match(/filename\s*=\s*([^;]+)/i)?.[1]?.trim();
  let candidate = quoted?.replace(/\\(.)/g, "$1") ?? plain;
  if (extended) {
    try { candidate = decodeURIComponent(extended.replace(/^"|"$/g, "")); } catch { /* fall back to the plain filename or stem */ }
  }
  candidate = candidate?.split(/[\\/]/).at(-1)?.replace(/[\u0000-\u001f\u007f]/g, "").trim() ?? "";
  if (!candidate || candidate === "." || candidate === "..") candidate = fallback;
  candidate = candidate.replace(/[^\p{L}\p{N}._-]/gu, "_").replace(/^\.+/, "");
  if (!candidate) candidate = fallback;
  const extension = `.${format === "jpeg" ? "jpg" : format}`;
  const currentExtension = /\.[A-Za-z0-9]+$/.exec(candidate)?.[0].toLowerCase();
  if (currentExtension !== extension) candidate = `${candidate.replace(/\.[A-Za-z0-9]+$/, "")}${extension}`;
  return candidate;
}

export type ExportFileResponse = { blob: Blob; filename: string; contentType: string };

/** Fetch a real preset export. The caller must gate this on presetExportImplemented. */
export async function requestExportFile(
  payload: PresetExportPayload,
  fallbackFilename: string,
  signal?: AbortSignal,
): Promise<ExportFileResponse> {
  const response = await post("/api/export-file", payload, signal);
  if (!response.ok) throw await responseError(response);
  const contentType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (contentType === "application/json" || contentType === "text/plain") throw await responseError(response);
  const expected = MIME_TYPES[payload.format];
  if (contentType && contentType !== expected) {
    throw new ExportClientError(`The server returned ${contentType || "an unknown file type"} for ${payload.format}.`);
  }
  const blob = await response.blob();
  if (blob.size === 0) throw new ExportClientError("The server returned an empty export.");
  return {
    blob: new Blob([blob], { type: expected }),
    contentType: expected,
    filename: safeFilename(response.headers.get("content-disposition"), fallbackFilename, payload.format),
  };
}
