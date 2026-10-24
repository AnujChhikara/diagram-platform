import { afterAll, beforeAll, expect, it } from "vitest";
import { readEmbeddedSource } from "@dg/export/source";
import { vi } from "vitest";
const cloudMocks = vi.hoisted(() => ({ png: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p7sAAAAASUVORK5CYII=", "base64") }));
vi.mock("@resvg/resvg-wasm", () => ({
  Resvg: class { render() { return { asPng: () => cloudMocks.png, pixels: new Uint8Array(4), width: 1, height: 1 }; } },
  initWasm: async () => {},
}));
vi.mock("@resvg/resvg-wasm/index_bg.wasm", () => ({ default: new ArrayBuffer(8) }));
vi.mock("@dg/fonts", () => ({
  FONT_FAMILY: "Inter",
  FONT_STACK: "Inter, sans-serif",
  EMBEDDED_FAMILY: "dg-inter",
  CSS_WEIGHT: { regular: 400, semibold: 600 },
  provideFonts: () => {},
  measureText: (text: string, size: number) => [...text].length * size * 0.6,
  widestLine: (lines: readonly string[], size: number) => Math.max(0, ...lines.map((line) => [...line].length * size * 0.6)),
  wrapText: (text: string) => [text],
  fontSubset: () => Buffer.from("font"),
}));
vi.mock("../../../packages/fonts/files/Inter-Regular.ttf", () => ({ default: new ArrayBuffer(8) }));
vi.mock("../../../packages/fonts/files/Inter-SemiBold.ttf", () => ({ default: new ArrayBuffer(8) }));
import worker from "../src/index.ts";
import { prepareExport } from "@dg/api";
import { renderPresetFile as renderCloudPresetFile } from "../src/engine.ts";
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
    .bind(await sha256("export-file-session"), alice.id, Date.now(), Date.now() + 3600000).run();
  harness.env.ASSETS = { fetch: async () => new Response("") } as Fetcher;
  queued = [];
  harness.env.JOBS = { send: async (message: unknown) => { queued.push(message); } } as Queue;
  enabled = { ...harness.env, APP_URL: APP, V1_PUBLISHING_ENABLED: "true" };
});

afterAll(async () => harness?.close());

const source = { files: { "private.dg": 'flow\nstep a "Cloud"\nstep b "File"\na -> b\n' }, entry: "private.dg" };
function post(options: { env?: Env; cookie?: boolean; origin?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.cookie !== false) headers.cookie = "dg_session=export-file-session";
  if (options.origin !== undefined) headers.origin = options.origin;
  return worker.fetch(new Request(`${APP}/api/export-file`, {
    method: "POST",
    headers,
    body: JSON.stringify(options.body ?? { ...source, preset: "raw", format: "svg" }),
  }), options.env ?? enabled);
}

it("applies the V1, origin, export-rate and account guards before file generation", async () => {
  expect((await post({ env: { ...enabled, V1_PUBLISHING_ENABLED: "false" }, cookie: false, origin: APP, body: null })).status).toBe(404);
  expect((await post({ cookie: false, origin: APP, body: null })).status).toBe(401);
  expect((await post({ origin: "https://attacker.test", body: null })).status).toBe(403);
  expect((await post({ env: { ...enabled, EXPORT_RATE_LIMITER: { limit: async () => ({ success: false }) } } as Env, cookie: false, origin: APP, body: null })).status).toBe(429);
  expect((await post({ env: { ...enabled, WRITE_RATE_LIMITER: { limit: async () => ({ success: false }) } } as Env, origin: APP, body: null })).status).toBe(429);
});

it("generates real private files and preserves cloud raster preset policy without spending or writes", async () => {
  const usageBefore = (await accountSummary(enabled, alice)).usage;
  const sourceBefore = JSON.stringify(source);

  const direct = await prepareExport({ ...source, preset: "slides-16-9", format: "svg", fonts: false }, "cloud");
  if (direct.ok) await renderCloudPresetFile(direct.compiled, direct.scene, direct.request.settings, direct.plan);

  const svgResponse = await post({ origin: APP, body: { ...source, preset: "slides-16-9", format: "svg", fonts: false } });
  expect(svgResponse.status).toBe(200);
  expect(svgResponse.headers.get("cache-control")).toBe("private, no-store");
  expect(svgResponse.headers.get("x-content-type-options")).toBe("nosniff");
  expect(svgResponse.headers.get("content-disposition")).toBe('attachment; filename="private.svg"');
  const svg = Buffer.from(await svgResponse.arrayBuffer());
  expect(svg.toString()).toContain('width="1920" height="1080" viewBox="0 0 1920 1080"');
  expect(readEmbeddedSource(svg)).toEqual(source);

  const pngResponse = await post({ origin: APP, body: { ...source, preset: "raw", format: "png" } });
  expect(pngResponse.status).toBe(200);
  expect(pngResponse.headers.get("content-type")).toBe("image/png");
  const png = Buffer.from(await pngResponse.arrayBuffer());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(readEmbeddedSource(png)).toEqual(source);

  const jpegResponse = await post({ origin: APP, body: { ...source, preset: "raw", format: "jpeg", source: true, background: false } });
  expect(jpegResponse.status).toBe(200);
  expect(jpegResponse.headers.get("content-type")).toBe("image/jpeg");
  expect(jpegResponse.headers.get("x-dg-export-warnings")).toContain("cannot%20preserve%20editable%20dg%20source");
  expect(Buffer.from(await jpegResponse.arrayBuffer()).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));

  const disabledRaster = await post({ origin: APP, body: { ...source, preset: "a4-portrait", format: "png" } });
  expect(disabledRaster.status).toBe(501);
  const pdf = await post({ origin: APP, body: { ...source, preset: "a4-portrait", format: "pdf" } });
  expect(pdf.status).toBe(501);

  const badSettings = await post({ origin: APP, body: { ...source, preset: "google-docs", format: "svg" } });
  expect(badSettings.status).toBe(400);
  const invalid = await post({ origin: APP, body: { files: { "private.dg": "not-a-kind\n# HIDDEN-SOURCE" }, entry: "private.dg", preset: "raw", format: "svg" } });
  expect(invalid.status).toBe(422);
  expect(await invalid.text()).not.toContain("HIDDEN-SOURCE");

  expect(JSON.stringify(source)).toBe(sourceBefore);
  expect((await accountSummary(enabled, alice)).usage).toEqual(usageBefore);
  expect(queued).toEqual([]);
  expect((await enabled.DB.prepare("SELECT COUNT(*) AS n FROM diagrams").first<{ n: number }>())?.n).toBe(0);
});
