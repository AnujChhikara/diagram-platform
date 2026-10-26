import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("../src/engine.ts", () => ({
  themeSvgFor: vi.fn(async () => "<svg/>"),
  viewerPng: vi.fn(async () => new Uint8Array([137, 80, 78, 71])),
  renderRaster: vi.fn(async () => ({ bytes: new Uint8Array([1]), contentType: "image/png" })),
  svgFor: vi.fn(async () => "<svg/>"),
  lightSvgFor: vi.fn(async () => "<svg/>"),
  thumbnailFor: vi.fn(async () => new Uint8Array([137, 80, 78, 71])),
}));
import worker from "../src/index.ts";
import { database, alice } from "./helpers/database.ts";
import { createDiagram } from "../src/diagrams.ts";
import { sha256 } from "../src/crypto.ts";
import type { Env } from "../src/env.ts";

const APP = "http://localhost";
let harness: Awaited<ReturnType<typeof database>>;
let env: Env;
let diagramId: string;
let revision: string;

beforeAll(async () => {
  harness = await database();
  await harness.env.DB.prepare("INSERT INTO sessions VALUES (?,?,?,?)")
    .bind(await sha256("client-scene-session"), alice.id, Date.now(), Date.now() + 3600000).run();
  harness.env.ASSETS = { fetch: async () => new Response("") } as Fetcher;
  env = { ...harness.env, APP_URL: APP };
  const row = await createDiagram(harness.env, alice, "u:alice", "client-scene.dg", "flow");
  diagramId = row.id;
  revision = row.revision;
});

afterAll(async () => harness?.close());

function post(options: { cookie?: boolean; origin?: string; body?: unknown; rawBody?: string | Uint8Array; env?: Env } = {}) {
  const headers: Record<string, string> = {};
  if (options.cookie !== false) headers.cookie = "dg_session=client-scene-session";
  if (options.origin !== undefined) headers.origin = options.origin;
  if (options.rawBody === undefined) headers["content-type"] = "application/json";
  else if (typeof options.rawBody === "string") headers["content-type"] = "application/json";
  return worker.fetch(new Request(`${APP}/api/diagrams/${diagramId}/client-scene`, {
    method: "POST",
    headers,
    body: options.rawBody === undefined ? JSON.stringify(options.body) : options.rawBody,
  }), options.env ?? env);
}

const scene = { width: 10, height: 10, items: [] };

it("saves an authorized client scene", async () => {
  const res = await post({ origin: APP, body: { revision, scene } });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect(res.headers.get("cache-control")).toBe("no-store");
});

it("rejects unauthenticated requests", async () => {
  const res = await post({ cookie: false, origin: APP, body: { revision, scene } });
  expect(res.status).toBe(401);
});

it("rejects cross-origin requests", async () => {
  const res = await post({ origin: "http://attacker.test", body: { revision, scene } });
  expect(res.status).toBe(403);
});

it("rejects stale revisions", async () => {
  const res = await post({ origin: APP, body: { revision: `${revision}-stale`, scene } });
  expect(res.status).toBe(409);
});

it("rejects malformed and oversized bodies", async () => {
  const malformed = await post({ origin: APP, rawBody: "{not json" });
  expect(malformed.status).toBe(400);

  const missingScene = await post({ origin: APP, body: { revision } });
  expect(missingScene.status).toBe(400);

  const extraKey = await post({ origin: APP, body: { revision, scene, extra: true } });
  expect(extraKey.status).toBe(400);

  const badRevision = await post({ origin: APP, body: { revision: 123, scene } });
  expect(badRevision.status).toBe(400);

  const badScene = await post({ origin: APP, body: { revision, scene: [1, 2, 3] } });
  expect(badScene.status).toBe(400);

  const oversized = await post({ origin: APP, rawBody: new Uint8Array(1_100_000).fill(97) });
  expect(oversized.status).toBe(413);

  const crossOriginMalformed = await post({ origin: "http://attacker.test", rawBody: "{not json" });
  expect(crossOriginMalformed.status).toBe(403);
});