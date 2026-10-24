import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BadRequest, CONTENT_TYPES, ExportPreviewLimitError, MAX_OPTIMIZE_BODY_BYTES, OptimizeLimitError, createLocalPresetFile, formatSource, importAny, importFromMermaid, mermaidFor, loadExamples, optimizeRequest, previewExport, readPngRequest, readRenderRequest, render, renderPng } from "./api.ts";

const HOST = process.env.DG_API_HOST ?? "127.0.0.1";
const PORT = Number(process.env.DG_API_PORT ?? 5180);
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;
const EXAMPLES_DIR = fileURLToPath(new URL("../../../examples", import.meta.url));

type Handler = (body: unknown) => Promise<unknown>;

class PayloadTooLarge extends Error {
  readonly status = 413;
}

const routes: Record<string, Handler> = {
  "POST /api/render": async (body) => render(readRenderRequest(body)),
  "POST /api/export-preview": async (body) => previewExport(body, "local"),
  "POST /api/format": async (body) => formatSource(body),
  "POST /api/import-mermaid": async (body) => importFromMermaid(body),
  "POST /api/import": async (body) => importAny(body),
  "POST /api/mermaid": async (body) => mermaidFor(body),
  "GET /api/examples": async () => ({ files: loadExamples(EXAMPLES_DIR) }),
  "GET /api/health": async () => ({ ok: true }),
  "GET /api/me": async () => ({ cloud: false, user: null, google: false, layoutOptimizer: true }),
};

/** Other routes keep their legacy 400 for oversize bodies; only the optimize route, given an explicit limit, returns 413. */
async function readBody(request: IncomingMessage, limit?: number): Promise<unknown> {
  if (request.method === "GET") return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > (limit ?? MAX_BODY_BYTES)) throw limit === undefined ? new BadRequest("request body too large") : new PayloadTooLarge("request body too large");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new BadRequest("body is not valid JSON");
  }
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

export async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const path = new URL(request.url ?? "/", "http://local").pathname;
  const key = `${request.method} ${path}`;
  try {
    if (key === "POST /api/export-file") {
      const result = await createLocalPresetFile(await readBody(request));
      if ("bytes" in result) {
        response.writeHead(200, {
          "content-type": result.contentType,
          "content-disposition": `attachment; filename="${result.filename}"`,
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
          "x-dg-export-warnings": encodeURIComponent(result.warnings.join("; ")),
        });
        response.end(result.bytes);
      } else send(response, 422, result);
      return;
    }
    if (key === "POST /api/optimize") {
      const result = await optimizeRequest(await readBody(request, MAX_OPTIMIZE_BODY_BYTES));
      send(response, result.ok ? 200 : 422, result);
      return;
    }
    if (key === "POST /api/png" || key === "POST /api/file") {
      const fileRequest = readPngRequest(await readBody(request));
      const result = await renderPng(fileRequest);
      if (Buffer.isBuffer(result)) {
        response.writeHead(200, { "content-type": CONTENT_TYPES[fileRequest.format ?? "png"], "cache-control": "no-store" });
        response.end(result);
      } else {
        send(response, 422, result);
      }
      return;
    }
    const route = routes[key];
    if (!route) {
      send(response, 404, { error: `no route for ${key}` });
      return;
    }
    const result = await route(await readBody(request));
    const status = key === "POST /api/export-preview" && typeof result === "object" && result !== null && "ok" in result && result.ok === false ? 422 : 200;
    send(response, status, result);
  } catch (error) {
    if (error instanceof BadRequest) {
      send(response, 400, { error: error.message });
      return;
    }
    if (error instanceof ExportPreviewLimitError || error instanceof OptimizeLimitError || error instanceof PayloadTooLarge) {

      send(response, error.status, { error: error.message });
      return;
    }
    console.error(error);
    send(response, 500, { error: "render failed" });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const server = createServer((request, response) => void handle(request, response));
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.listen(PORT, HOST, () => console.log(`dg api on http://${HOST}:${PORT}`));

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => server.close(() => process.exit(0)));
  }
}
