import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("../src/engine.ts", () => ({
  themeSvgFor: vi.fn(async () => "<svg />"),
  viewerPng: vi.fn(async () => new Uint8Array([137, 80, 78, 71])),
}));
import worker from "../src/index.ts";
import type { Env } from "../src/env.ts";
import { accountSummary } from "../src/accounts.ts";
import { sha256 } from "../src/crypto.ts";
import { database, alice } from "./helpers/database.ts";

const APP = "https://diagrams.test";
let harness: Awaited<ReturnType<typeof database>>;
let enabled: Env;
let queued: unknown[];

beforeAll(async () => {
  harness = await database();
  await harness.env.DB.prepare("INSERT INTO sessions VALUES (?,?,?,?)")
    .bind(await sha256("export-preview-session"), alice.id, Date.now(), Date.now() + 3600000).run();
  harness.env.ASSETS = { fetch: async () => new Response("") } as Fetcher;
  queued = [];
  harness.env.JOBS = { send: async (message: unknown) => { queued.push(message); } } as Queue;
  enabled = { ...harness.env, APP_URL: APP, V1_PUBLISHING_ENABLED: "true" };
});

afterAll(async () => harness?.close());

type Options = { env?: Env; cookie?: boolean; origin?: string; body?: unknown };
function post(options: Options = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.cookie !== false) headers.cookie = "dg_session=export-preview-session";
  if (options.origin !== undefined) headers.origin = options.origin;
  const body = options.body === undefined
    ? { files: { "private.dg": "flow\nstep a \"Private\"\n" }, entry: "private.dg", preset: "google-docs", format: "png" }
    : options.body;
  return worker.fetch(new Request(`${APP}/api/export-preview`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }), options.env ?? enabled);
}

it("gates the route before compilation on feature flag, origin, authentication, and rate limits", async () => {
  const disabled = { ...enabled, V1_PUBLISHING_ENABLED: "false" };
  expect((await post({ env: disabled, cookie: false, origin: APP, body: null })).status).toBe(404);
  expect((await post({ cookie: false, origin: APP, body: null })).status).toBe(401);
  expect((await post({ origin: "https://attacker.test", body: null })).status).toBe(403);

  const exportLimited = { ...enabled, EXPORT_RATE_LIMITER: { limit: async () => ({ success: false }) } } as Env;
  expect((await post({ env: exportLimited, cookie: false, origin: APP, body: null })).status).toBe(429);

  const accountLimited = { ...enabled, WRITE_RATE_LIMITER: { limit: async () => ({ success: false }) } } as Env;
  expect((await post({ env: accountLimited, origin: APP, body: null })).status).toBe(429);
});

it("returns a private cloud estimate without source, storage, usage, or queue writes", async () => {
  const before = await accountSummary(enabled, alice);
  const diagramsBefore = await enabled.DB.prepare("SELECT COUNT(*) AS n FROM diagrams").first<{ n: number }>();
  const secret = "DO-NOT-RETURN-THIS-SOURCE";
  const response = await post({ origin: APP, body: { files: { "private.dg": `flow\n# ${secret}\nstep a \"Private\"\n` }, entry: "private.dg", preset: "google-docs", format: "png" } });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  const text = await response.text();
  expect(text).not.toContain(secret);
  expect(text).not.toContain("private.dg");
  expect(text).not.toContain("<svg");
  expect(JSON.parse(text)).toMatchObject({
    ok: true,
    compiled: true,
    saved: false,
    presetExportImplemented: true,
    formatRuntimeCapability: { runtime: "cloud", format: "png", scope: "generic-format-rendering", renderable: true },
  });
  expect((await accountSummary(enabled, alice)).usage).toEqual(before.usage);
  expect((await enabled.DB.prepare("SELECT COUNT(*) AS n FROM diagrams").first<{ n: number }>())?.n).toBe(diagramsBefore?.n);
  expect(queued).toEqual([]);

  const invalid = await post({ origin: APP, body: { files: { "private.dg": "not-a-kind" }, entry: "private.dg", preset: "raw", format: "svg" } });
  expect(invalid.status).toBe(422);
  expect(await invalid.json()).toMatchObject({ ok: false, compiled: false, saved: false });
});

it("reports generic cloud format capability without claiming preset-aware downloads", async () => {
  for (const entry of ["toString", "constructor", "__proto__"]) {
    const malformed = await post({ origin: APP, body: { files: { "x.dg": "flow" }, entry, preset: "raw", format: "svg" } });
    expect(malformed.status).toBe(400);
  }

  for (const [preset, format, renderable] of [["a4-portrait", "pdf", false], ["a4-portrait", "png", true]] as const) {
    const response = await post({ origin: APP, body: { files: { "x.dg": "flow" }, entry: "x.dg", preset, format } });
    expect(response.status).toBe(200);
    const result = await response.json() as { presetExportImplemented: boolean; formatRuntimeCapability: { format: string; scope: string; renderable: boolean; httpStatus?: number; reason?: string } };
    expect(result.presetExportImplemented).toBe(false);
    expect(result.formatRuntimeCapability).toMatchObject({ format, scope: "generic-format-rendering", renderable });
    if (!renderable) expect(result.formatRuntimeCapability).toMatchObject({ httpStatus: 501, reason: expect.any(String) });
  }
});
