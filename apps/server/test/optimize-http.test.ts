import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { handle } from "../src/main.ts";

const FIXTURE = new URL("../../../evals/quality-corpus/cases/usecase/dense-clinic-booking.dg", import.meta.url);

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

async function post(body: unknown, raw?: string): Promise<Response> {
  return fetch(`${base}/api/optimize`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  });
}

function flowWithNodes(count: number): string {
  return `flow\n${Array.from({ length: count }, (_, index) => `step n${index} "Node ${index}"`).join("\n")}\n`;
}

it("returns an unapplied, unsaved proposal for the dense fixture", async () => {
  const name = "dense-clinic-booking.dg";
  const response = await post({ files: { [name]: readFileSync(FIXTURE, "utf8") }, entry: name, preset: "google-docs" });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({
    ok: true,
    applied: false,
    saved: false,
    outcome: "proposal",
    currentSource: { qualityOk: false, severeErrors: 1 },
    proposal: { available: true, direction: "down", after: { severeErrors: 0 } },
    optimization: { presetId: "google-docs", chosenDirection: "down", changed: true },
  });
});

it("uses 422 for compiler diagnostics without echoing the draft text", async () => {
  const secret = "NEVER-ECHO-LOCAL-DRAFT";
  const response = await post({ files: { "bad.dg": `flow\nsetp a\n# ${secret}` }, entry: "bad.dg", preset: "raw" });
  expect(response.status).toBe(422);
  const text = await response.text();
  expect(text).toContain('"compiled":false');
  expect(text).not.toContain(secret);
});

it("uses 400 for client budgets, unknown presets and malformed bodies", async () => {
  expect((await post({ files: { "a.dg": "flow" }, entry: "a.dg", limits: { nodes: 10_000 } })).status).toBe(400);
  expect((await post({ files: { "a.dg": "flow" }, entry: "a.dg", preset: "missing" })).status).toBe(400);
  expect((await post({ files: { "a.dg": "flow" }, entry: "a.dg", preset: "constructor" })).status).toBe(400);
  expect((await post(null)).status).toBe(400);
  expect((await post(undefined, "not json")).status).toBe(400);
});

it("uses 413 when the layout exceeds the server budget, not a server error", async () => {
  const response = await post({ files: { "many.dg": flowWithNodes(101) }, entry: "many.dg", preset: "raw" });
  expect(response.status).toBe(413);
  expect(await response.text()).toContain("limited to 100 declared nodes");
});

it("bounds the body before parsing: an oversized invalid body is 413, not 400", async () => {
  const response = await post(undefined, "x".repeat(300 * 1024));
  expect(response.status).toBe(413);
  expect(await response.text()).not.toContain("xxxxxxxx");
});

it("keeps the legacy 400 for oversized bodies on other routes", async () => {
  const response = await fetch(`${base}/api/render`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "x".repeat(4 * 1024 * 1024 + 1),
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "request body too large" });
});

it("keeps the local API open without adding cross-origin headers, and reports the capability", async () => {
  const response = await fetch(`${base}/api/me`);
  expect(await response.json()).toMatchObject({ cloud: false, layoutOptimizer: true });
  expect(response.headers.get("access-control-allow-origin")).toBeNull();
  expect((await fetch(`${base}/api/optimize`)).status).toBe(404);
});
