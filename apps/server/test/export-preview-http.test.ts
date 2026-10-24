import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, expect, it } from "vitest";
import { handle } from "../src/main.ts";

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((request, response) => void handle(request, response));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("expected loopback server address");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

async function post(body: unknown): Promise<Response> {
  return fetch(`${base}/api/export-preview`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

it("serves the bounded preview contract on the local HTTP server", async () => {
  const response = await post({ files: { "local.dg": "flow\nstep a \"Local\"\n" }, entry: "local.dg", preset: "raw", format: "svg" });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({
    ok: true,
    compiled: true,
    saved: false,
    preset: { id: "raw" },
    presetExportImplemented: false,
    formatRuntimeCapability: { runtime: "local", format: "svg", scope: "generic-format-rendering", renderable: true },
  });
});

it("uses HTTP 422 for compiler diagnostics and 400 for malformed requests", async () => {
  const invalid = await post({ files: { "invalid.dg": "not-a-kind" }, entry: "invalid.dg", preset: "raw", format: "svg" });
  expect(invalid.status).toBe(422);
  expect(await invalid.json()).toMatchObject({ ok: false, compiled: false, saved: false });

  const malformed = await post({ files: { "local.dg": "flow" }, entry: "local.dg", preset: "missing", format: "svg" });
  expect(malformed.status).toBe(400);

  for (const entry of ["toString", "constructor", "__proto__"]) {
    const inherited = await post({ files: { "local.dg": "flow\nstep a \"Local\"\n" }, entry, preset: "raw", format: "svg" });
    expect(inherited.status).toBe(400);
  }
});
