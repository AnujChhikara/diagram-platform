export type Severity = "error" | "warning";

export type Diagnostic = {
  code: string;
  severity: Severity;
  message: string;
  line: number;
  column: number;
  fix?: { line: number; column: number; endColumn: number; text: string };
};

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
  constructor(message: string, readonly status?: number) { super(message); }
}

async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  const init: RequestInit = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
  if (signal) init.signal = signal;
  const response = await fetch(path, init);
  if (!response.ok && response.status !== 422) {
    const detail = await response.json().catch(() => ({ error: response.statusText }));
    throw new ApiError((detail as { error?: string }).error ?? `request failed (${response.status})`, response.status);
  }
  return response;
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
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted', 'AbortError');
  }

  const { render } = await import('@dg/api');

  if (signal?.aborted) {
    throw new DOMException('The operation was aborted', 'AbortError');
  }

  const result = await render({ files, entry, theme, background, source, fonts });

  if (signal?.aborted) {
    throw new DOMException('The operation was aborted', 'AbortError');
  }

  return result;
}

export async function formatDiagram(files: Files, entry: string): Promise<{ text?: string; diagnostics: Diagnostic[] }> {
  return (await post("/api/format", { files, entry })).json();
}

export async function pngDiagram(
  files: Files,
  entry: string,
  options: { theme: "light" | "dark"; scale?: number; docs?: boolean; format?: "png" | "jpeg" | "pdf"; source?: boolean },
  signal?: AbortSignal,
): Promise<Blob> {
  const response = await post("/api/file", { files, entry, ...options }, signal);
  if (!response.ok) throw new ApiError("fix the errors in the diagram first");
  return response.blob();
}

export async function loadExamples(signal?: AbortSignal): Promise<Files> {
  const response = await fetch("/api/examples", { signal });
  if (!response.ok) throw new ApiError("could not load the examples");
  return ((await response.json()) as { files: Files }).files;
}

export function svgUrl(svg: string): string {
  return URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
}

export type MermaidImport = { source: string; kind: string; warnings: string[]; diagnostics: Diagnostic[] };

export async function importMermaid(mermaid: string): Promise<MermaidImport> {
  return (await post("/api/import-mermaid", { mermaid })).json();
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

export async function importDiagram(text: string, format?: ImportFormat): Promise<MermaidImport & { format: ImportFormat }> {
  return (await post("/api/import", format === undefined ? { text } : { text, format })).json();
}

export async function mermaidExport(files: Files, entry: string): Promise<{ ok: boolean; mermaid?: string; warnings: string[]; diagnostics: Diagnostic[] }> {
  return (await post("/api/mermaid", { files, entry })).json();
}
