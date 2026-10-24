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

async function postFile(body: unknown): Promise<Response> {
  return fetch(`${base}/api/export-file`, {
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
    presetExportImplemented: true,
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

it("returns actual local preset bytes with safe attachment metadata and no publication claim", async () => {
  const input = { files: { "local diagram.dg": 'flow\nstep a "Local"\nstep b "Output"\na -> b\n' }, entry: "local diagram.dg" };
  const svg = await postFile({ ...input, preset: "a4-portrait", format: "svg" });
  expect(svg.status).toBe(200);
  expect(svg.headers.get("content-type")).toContain("image/svg+xml");
  expect(svg.headers.get("content-disposition")).toBe('attachment; filename="local-diagram.svg"');
  expect(svg.headers.get("cache-control")).toBe("private, no-store");
  expect(svg.headers.get("x-content-type-options")).toBe("nosniff");
  const svgText = await svg.text();
  expect(svgText).toContain('width="794" height="1123" viewBox="0 0 794 1123"');
  expect(svgText).toContain("translate(");
  expect(svgText).not.toMatch(/publish|published/i);

  const png = await postFile({ ...input, preset: "google-docs", format: "png", source: false });
  expect(png.status).toBe(200);
  expect(png.headers.get("content-type")).toBe("image/png");
  const pngBytes = Buffer.from(await png.arrayBuffer());
  expect(pngBytes.subarray(1, 4).toString()).toBe("PNG");
  expect(pngBytes.readUInt32BE(16)).toBe(624 * 3);
  const preview = await post({ ...input, preset: "google-docs", format: "png", source: false });
  const previewBody = await preview.json() as { dimensions: { estimated: { width: number; height: number } } };
  expect({ width: pngBytes.readUInt32BE(16), height: pngBytes.readUInt32BE(20) }).toEqual({
    width: previewBody.dimensions.estimated.width,
    height: previewBody.dimensions.estimated.height,
  });

  const jpeg = await postFile({ ...input, preset: "raw", format: "jpeg", source: true, background: false });
  expect(jpeg.status).toBe(200);
  expect(jpeg.headers.get("content-type")).toBe("image/jpeg");
  expect(jpeg.headers.get("x-dg-export-warnings")).toContain("cannot%20preserve%20editable%20dg%20source");

  const pdf = await postFile({ ...input, preset: "a4-landscape", format: "pdf" });
  expect(pdf.status).toBe(200);
  const pdfText = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
  expect(pdfText).toContain("/MediaBox [0 0 842.25 595.5]");
  expect(pdfText).toContain("/EmbeddedFile");
});

it("rejects bad settings and invalid source without leaking source text", async () => {
  const badSettings = await postFile({ files: { "x.dg": "flow" }, entry: "x.dg", preset: "google-docs", format: "svg" });
  expect(badSettings.status).toBe(400);

  const secret = "NEVER-ECHO-INVALID-SOURCE";
  const invalid = await postFile({ files: { "x.dg": `not-a-kind\n# ${secret}` }, entry: "x.dg", preset: "raw", format: "svg" });
  expect(invalid.status).toBe(422);
  expect(await invalid.text()).not.toContain(secret);

  const declarations = Array.from({ length: 501 }, (_, index) => `step n${index} "Node ${index}"`).join("\n");
  const tooLarge = await postFile({ files: { "large.dg": `flow\n${declarations}\n` }, entry: "large.dg", preset: "raw", format: "svg" });
  expect(tooLarge.status).toBe(413);
  expect(await tooLarge.text()).not.toContain("step n");
});
