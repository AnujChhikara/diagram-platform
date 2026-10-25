import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("../src/engine.ts", () => ({
  renderRaster: vi.fn(),
  renderPresetFile: vi.fn(),
  themeSvgFor: vi.fn(async () => "<svg />"),
  viewerPng: vi.fn(async () => new Uint8Array([137, 80, 78, 71])),
}));
import worker from "../src/index.ts";
import type { Env } from "../src/env.ts";
import { createDiagram, readCurrent, access } from "../src/diagrams.ts";
import { sha256 } from "../src/crypto.ts";
import { database, alice, bob } from "./helpers/database.ts";

const APP = "https://diagrams.test";
const LOCAL = "http://localhost";
const carol = { id: "carol", email: "carol@example.test", name: "Carol", avatarUrl: null };
const DENSE = readFileSync(new URL("../../../evals/quality-corpus/cases/usecase/dense-clinic-booking.dg", import.meta.url), "utf8");
const FLOW = 'flow\nstep a "A"\nstep b "B"\na -> b\n';

let harness: Awaited<ReturnType<typeof database>>;
let enabled: Env;
let production: Env;
let queued: unknown[];

beforeAll(async () => {
  harness = await database({ teamAccess: true });
  const { env } = harness;
  const session = async (token: string, userId: string) => env.DB.prepare("INSERT INTO sessions VALUES (?,?,?,?)").bind(await sha256(token), userId, Date.now(), Date.now() + 3600000).run();
  await env.DB.prepare("INSERT INTO users VALUES (?,?,?,?,NULL,0,0)").bind(carol.id, carol.id, carol.email, carol.name).run();
  await env.DB.prepare("INSERT OR REPLACE INTO account_plan_assignments (user_id, plan_id) VALUES (?, ?)").bind(carol.id, "contact").run();
  await session("optimize-alice", alice.id);
  await session("optimize-bob", bob.id);
  await session("optimize-carol", carol.id);
  await env.DB.prepare("INSERT INTO teams VALUES ('optteam','Team','alice',0)").run();
  await env.DB.prepare("INSERT INTO team_members VALUES ('optteam','alice','owner',0)").run();
  await env.DB.prepare("INSERT INTO team_members VALUES ('optteam','carol','viewer',0)").run();
  env.ASSETS = { fetch: async () => new Response("") } as Fetcher;
  queued = [];
  env.JOBS = { send: async (message: unknown) => { queued.push(message); }, sendBatch: async () => {} } as unknown as Queue;
  production = { ...env, APP_URL: APP };
  enabled = { ...production, LAYOUT_OPTIMIZER_ENABLED: "true" };
});

afterAll(async () => harness?.close());

type Options = { env?: Env; as?: "alice" | "bob" | "carol" | null; origin?: string | null; body?: unknown; raw?: string };
function call(method: string, path: string, options: Options = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.as !== null) headers.cookie = `dg_session=optimize-${options.as ?? "alice"}`;
  if (options.origin !== undefined && options.origin !== null) headers.origin = options.origin;
  const body = options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  return worker.fetch(new Request(`${APP}${path}`, { method, headers, body }), options.env ?? enabled);
}
const post = (path: string, body: unknown, options: Options = {}) => call("POST", path, { origin: APP, body, ...options });

async function snapshot(diagramId?: string) {
  const { env } = harness;
  const scalar = async (sql: string, ...binds: unknown[]) => (await env.DB.prepare(sql).bind(...binds).first<{ n: number }>())!.n;
  const row = diagramId === undefined ? null : await env.DB.prepare("SELECT version, updated_at, source_key, name, space FROM diagrams WHERE id = ?").bind(diagramId).first();
  return {
    diagrams: await scalar("SELECT COUNT(*) AS n FROM diagrams"),
    versions: await scalar("SELECT COUNT(*) AS n FROM diagram_versions"),
    audit: await scalar("SELECT COUNT(*) AS n FROM audit_log"),
    receipts: await scalar("SELECT COUNT(*) AS n FROM idempotency_keys"),
    snapshots: await scalar("SELECT COUNT(*) AS n FROM render_snapshots"),
    drafts: await scalar("SELECT COUNT(*) AS n FROM publication_drafts"),
    objects: (await env.BUCKET.list()).objects.map((object) => object.key).sort(),
    queued: queued.length,
    row,
  };
}

it("keeps the optimizer off in production unless the flag is true, and reports it truthfully", async () => {
  expect((await post("/api/optimize", { files: { "a.dg": FLOW }, entry: "a.dg" }, { env: production })).status).toBe(404);
  expect(await (await call("GET", "/api/me", { env: production, as: null })).json()).toMatchObject({ layoutOptimizer: false });
  expect(await (await call("GET", "/api/me", { env: enabled, as: null })).json()).toMatchObject({ layoutOptimizer: true });
  const local = { ...production, APP_URL: LOCAL };
  expect(await (await call("GET", "/api/me", { env: local, as: null })).json()).toMatchObject({ layoutOptimizer: true });
  expect((await post("/api/optimize", { files: { "a.dg": FLOW }, entry: "a.dg" }, { env: { ...production, LAYOUT_OPTIMIZER_ENABLED: "false" } })).status).toBe(404);
});

it("requires a signed-in session and a same-origin browser POST before reading the body", async () => {
  const body = { files: { "a.dg": FLOW }, entry: "a.dg" };
  expect((await post("/api/optimize", body, { as: null })).status).toBe(401);
  expect((await post("/api/optimize", body, { origin: "https://attacker.test" })).status).toBe(403);
  const row = await createDiagram(harness.env, alice, "u:alice", "auth-check.dg", FLOW);
  expect((await post(`/api/v1/diagrams/${row.id}/optimize`, { expectedRevision: row.revision }, { as: null })).status).toBe(401);
  expect((await post(`/api/v1/diagrams/${row.id}/optimize`, { expectedRevision: row.revision }, { origin: "https://attacker.test" })).status).toBe(403);
});

it("uses the export rate limit for both optimizer routes", async () => {
  const limited = { ...enabled, EXPORT_RATE_LIMITER: { limit: async () => ({ success: false }) } } as Env;
  expect((await post("/api/optimize", { files: { "a.dg": FLOW }, entry: "a.dg" }, { env: limited })).status).toBe(429);
});

it("returns an unsaved draft proposal and stores nothing", async () => {
  const before = await snapshot();
  const response = await post("/api/optimize", { files: { "clinic.dg": DENSE }, entry: "clinic.dg", preset: "google-docs" });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true, applied: false, saved: false, outcome: "proposal", proposal: { direction: "down", after: { severeErrors: 0 } } });
  expect(await snapshot()).toEqual(before);
});

it("bounds bodies before parsing and rejects client-supplied limits", async () => {
  expect((await post("/api/optimize", undefined, { raw: "x".repeat(300 * 1024) })).status).toBe(413);
  expect((await post("/api/optimize", { files: { "a.dg": FLOW }, entry: "a.dg", limits: { nodes: 9999 } })).status).toBe(400);
  const row = await createDiagram(harness.env, alice, "u:alice", "limits.dg", FLOW);
  expect((await post(`/api/v1/diagrams/${row.id}/optimize`, { expectedRevision: row.revision, limits: { nodes: 9999 } })).status).toBe(400);
  expect((await post(`/api/v1/diagrams/${row.id}/optimize`, undefined, { raw: "x".repeat(300 * 1024) })).status).toBe(413);
});

it("returns the saved identity and writes nothing for a current revision", async () => {
  const row = await createDiagram(harness.env, alice, "u:alice", "clinic-saved.dg", DENSE);
  const before = await snapshot(row.id);
  const response = await post(`/api/v1/diagrams/${row.id}/optimize`, { expectedRevision: row.revision, preset: "google-docs" });
  expect(response.status).toBe(200);
  const body = await response.json() as { baseRevision: string; version: number; dependencyDigest?: string; applied: boolean; saved: boolean; proposal: { direction: string } };
  expect(body).toMatchObject({ baseRevision: row.revision, version: row.version, applied: false, saved: false, proposal: { direction: "down" } });
  expect(typeof body.dependencyDigest).toBe("string");
  expect(await snapshot(row.id)).toEqual(before);
  expect(await readCurrent(harness.env, await access(harness.env, alice, row.id, "read"))).toBe(DENSE);
});

it("rejects a stale revision with 409 and writes nothing", async () => {
  const row = await createDiagram(harness.env, alice, "u:alice", "stale.dg", FLOW);
  const before = await snapshot(row.id);
  const response = await post(`/api/v1/diagrams/${row.id}/optimize`, { expectedRevision: "stale-revision" });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: "REVISION_CONFLICT", currentRevision: row.revision, currentVersion: row.version });
  expect(await snapshot(row.id)).toEqual(before);
});

it("gives outsiders 404 and team viewers read access to a saved diagram and its team-space imports", async () => {
  await createDiagram(harness.env, alice, "t:optteam", "lib.dg", 'model lib\nservice s0 "S0"\n');
  const team = await createDiagram(harness.env, alice, "t:optteam", "team.dg", 'architecture "Team"\nuse ./lib.dg\n');
  const before = await snapshot(team.id);
  expect((await post(`/api/v1/diagrams/${team.id}/optimize`, { expectedRevision: team.revision }, { as: "bob" })).status).toBe(404);
  const viewer = await post(`/api/v1/diagrams/${team.id}/optimize`, { expectedRevision: team.revision }, { as: "carol" });
  expect(viewer.status).toBe(200);
  expect(await viewer.json()).toMatchObject({ ok: true, applied: false, saved: false, baseRevision: team.revision, version: team.version });
  expect(await snapshot(team.id)).toEqual(before);
});

it("checks the source ACL before reading an outsider's malformed or oversized body", async () => {
  const row = await createDiagram(harness.env, alice, "u:alice", "acl-first.dg", FLOW);
  expect((await post(`/api/v1/diagrams/${row.id}/optimize`, undefined, { as: "bob", raw: "not json" })).status).toBe(404);
  expect((await post(`/api/v1/diagrams/${row.id}/optimize`, undefined, { as: "bob", raw: "x".repeat(300 * 1024) })).status).toBe(404);
});

it("counts declarations pulled in through imports against the server budget", async () => {
  await createDiagram(harness.env, alice, "t:optteam", "many.dg", `model many\n${Array.from({ length: 101 }, (_, i) => `service m${i} "M${i}"`).join("\n")}\n`);
  const view = await createDiagram(harness.env, alice, "t:optteam", "view.dg", 'architecture "View"\nuse ./many.dg\n');
  const response = await post(`/api/v1/diagrams/${view.id}/optimize`, { expectedRevision: view.revision }, { as: "alice" });
  expect(response.status).toBe(413);
});

it("returns 422 for a saved diagram with compile errors, with no source echo", async () => {
  const secret = "NEVER-ECHO-SAVED-SOURCE";
  const row = await createDiagram(harness.env, alice, "u:alice", "broken.dg", `flow\nsetp a\n# ${secret}`);
  const response = await post(`/api/v1/diagrams/${row.id}/optimize`, { expectedRevision: row.revision });
  expect(response.status).toBe(422);
  const text = await response.text();
  expect(text).toContain('"compiled":false');
  expect(text).not.toContain(secret);
});

it("caps the saved dependency bundle at 256 KB before compiling", async () => {
  const padding = "x".repeat(60 * 1024);
  for (let index = 0; index < 5; index += 1) await createDiagram(harness.env, alice, "t:optteam", `pad${index}.dg`, `model pad${index}\n# ${padding}\n`);
  const main = await createDiagram(harness.env, alice, "t:optteam", "padded.dg", `architecture "Padded"\n${[0, 1, 2, 3, 4].map((index) => `use ./pad${index}.dg`).join("\n")}\n`);
  const response = await post(`/api/v1/diagrams/${main.id}/optimize`, { expectedRevision: main.revision });
  expect(response.status).toBe(413);
  expect(await response.text()).toContain("256 KB optimizer budget");
});
