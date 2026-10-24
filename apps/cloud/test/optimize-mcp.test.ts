import { createRequire } from "node:module";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createCloudServer } from "../src/mcp.ts";
import { createDiagram, readCurrent, access, type DiagramSummary } from "../src/diagrams.ts";
import type { Env, User } from "../src/env.ts";

vi.mock("../src/engine.ts", () => ({ renderRaster: vi.fn(), viewerPng: vi.fn(async () => new Uint8Array([1, 2, 3])) }));

const require = createRequire(realpathSync(resolve(__dirname, "../node_modules/wrangler/package.json")));
const { Miniflare } = require("miniflare");

const user: User = { id: "alice", email: "alice@example.test", name: "Alice", avatarUrl: null };
const APP = "https://diagrams.test";
const DENSE = readFileSync(new URL("../../../evals/quality-corpus/cases/usecase/dense-clinic-booking.dg", import.meta.url), "utf8");
const FLOW = 'flow\nstep a "A"\nstep b "B"\na -> b\n';
const SEQUENCE = "sequence\na -> b: hi\n";

let mf: any;
let env: Env;

type Result = { isError?: boolean; content: { type: string; text?: string }[] };

async function setupMcp(options: Partial<Env> = {}): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createCloudServer({ ...env, ...options }, user).connect(serverSide);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientSide);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Result> {
  return (await client.callTool({ name, arguments: args })) as Result;
}

function json(result: Result): Record<string, unknown> {
  return JSON.parse(result.content[0]!.text!) as Record<string, unknown>;
}

async function state(id: string) {
  const row = await env.DB.prepare("SELECT version, updated_at, source_key FROM diagrams WHERE id = ?").bind(id).first();
  const versions = await env.DB.prepare("SELECT COUNT(*) AS n FROM diagram_versions WHERE diagram_id = ?").bind(id).first<{ n: number }>();
  const audit = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log").first<{ n: number }>();
  return { row, versions: versions!.n, audit: audit!.n, source: await readCurrent(env, (await access(env, user, id, "read"))) };
}

beforeAll(async () => {
  mf = new Miniflare({
    workers: [
      {
        config: {
          name: "optimize-mcp",
          compatibilityDate: "2026-10-01",
          env: { DB: { type: "d1", id: "test" }, BUCKET: { type: "r2", name: "sources" } },
          manifest: { mainModule: "index.js", modules: { "index.js": { type: "esm", contents: 'export default {fetch(){return new Response("ok")}}' } } },
        },
      },
    ],
  });
  const DB = await mf.getD1Database("DB");
  const BUCKET = await mf.getR2Bucket("BUCKET");
  for (const file of readdirSync(resolve(__dirname, "../migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(resolve(__dirname, "../migrations", file), "utf8");
    const statements = sql.replace(/^--.*$/gm, "").match(/\s*CREATE TRIGGER[\s\S]*?^END;|(?:[^;]+;)/gm) ?? [];
    for (const statement of statements) await DB.prepare(statement).run();
  }
  await DB.prepare("INSERT INTO users VALUES ('alice','alice','alice@example.test','Alice',NULL,0,0)").run();
  env = { DB, BUCKET, APP_URL: APP, JOBS: { send: async () => {}, sendBatch: async () => {} } } as unknown as Env;
});

afterAll(async () => mf?.dispose());

beforeEach(async () => {
  const objects = (await env.BUCKET.list()).objects;
  if (objects.length) await env.BUCKET.delete(objects.map((object: { key: string }) => object.key));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM diagrams"),
    env.DB.prepare("DELETE FROM diagram_versions"),
    env.DB.prepare("DELETE FROM account_daily_usage"),
    env.DB.prepare("DELETE FROM account_plan_assignments"),
    env.DB.prepare("DELETE FROM audit_log"),
    env.DB.prepare("DELETE FROM idempotency_keys"),
    env.DB.prepare("UPDATE account_plans SET daily_new_diagrams=20,daily_saved_edits=1000 WHERE id='free'"),
  ]);
});

describe("remote optimize_layout", () => {
  it("is advertised read-only only when the layout optimizer capability is on", async () => {
    const enabled = await setupMcp({ LAYOUT_OPTIMIZER_ENABLED: "true" });
    const tool = (await enabled.listTools()).tools.find((item) => item.name === "optimize_layout");
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true, destructiveHint: false });
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(["diagramId", "preset", "expectedRevision"]));
    expect(Object.keys(tool?.inputSchema.properties ?? {})).not.toEqual(expect.arrayContaining(["output", "write", "source"]));

    const disabled = await setupMcp({ LAYOUT_OPTIMIZER_ENABLED: undefined, APP_URL: APP });
    expect((await disabled.listTools()).tools.map((item) => item.name)).not.toContain("optimize_layout");
  });

  it("proposes a direction for a saved diagram without saving, versioning or capturing", async () => {
    const row = await createDiagram(env, user, "u:alice", "clinic.dg", DENSE);
    const before = await state(row.id);
    const client = await setupMcp({ LAYOUT_OPTIMIZER_ENABLED: "true" });
    const result = await call(client, "optimize_layout", { diagramId: row.id, preset: "google-docs" });
    expect(result.isError).not.toBe(true);
    expect(json(result)).toMatchObject({ applied: false, saved: false, outcome: "proposal", baseRevision: row.revision, version: row.version, proposal: { direction: "down", after: { severeErrors: 0 } } });
    expect(await state(row.id)).toEqual(before);
  });

  it("refuses a stale revision as a normal conflict without writes", async () => {
    const row = await createDiagram(env, user, "u:alice", "stale.dg", FLOW);
    const before = await state(row.id);
    const client = await setupMcp({ LAYOUT_OPTIMIZER_ENABLED: "true" });
    const result = await call(client, "optimize_layout", { diagramId: row.id, expectedRevision: "old-revision" });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("this diagram changed somewhere else");
    expect(result.content[0]!.text).toContain("REVISION_CONFLICT");
    expect(await state(row.id)).toEqual(before);
  });

  it("returns a normal tool error for a diagram outside the account", async () => {
    const client = await setupMcp({ LAYOUT_OPTIMIZER_ENABLED: "true" });
    const result = await call(client, "optimize_layout", { diagramId: "00000000-0000-4000-8000-000000000000" });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("diagram not found");
  });
});

describe("set_direction through the explicit edit contracts", () => {
  it("applies a layered direction with edit_diagram and keeps the other content", async () => {
    const row = await createDiagram(env, user, "u:alice", "direction.dg", FLOW);
    const client = await setupMcp();
    const result = await call(client, "edit_diagram", { diagramId: row.id, expectedRevision: row.revision, operations: [{ op: "set_direction", direction: "down" }] });
    expect(result.isError).not.toBe(true);
    expect(json(result)).toMatchObject({ saved: "direction.dg", version: row.version + 1 });
    const saved = await state(row.id);
    expect(saved.source).toContain("direction down\n");
    expect(saved.source).toContain('step a "A"');
  });

  it("rejects set_direction on a sequence before any write", async () => {
    const row = await createDiagram(env, user, "u:alice", "sequence.dg", SEQUENCE);
    const before = await state(row.id);
    const client = await setupMcp();
    const result = await call(client, "edit_diagram", { diagramId: row.id, expectedRevision: row.revision, operations: [{ op: "set_direction", direction: "right" }] });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("EDIT_INVALID");
    expect(result.content[0]!.text).toContain("laid out automatically");
    expect(await state(row.id)).toEqual(before);
  });

  it("previews set_direction without saving and advertises it only for layered kinds", async () => {
    const row: DiagramSummary = await createDiagram(env, user, "u:alice", "preview-direction.dg", FLOW);
    const client = await setupMcp();
    const preview = await call(client, "preview_changes", { diagramId: row.id, expectedRevision: row.revision, operations: [{ op: "set_direction", direction: "down" }], format: "svg" });
    expect(preview.isError).not.toBe(true);
    expect(json(preview)).toMatchObject({ saved: false, changed: true });
    expect((await state(row.id)).versions).toBe(1);

    const capabilities = json(await call(client, "get_capabilities")) as { operations: string[]; operationRestrictions: Record<string, string>; kinds: Record<string, { supportedOperations: string[] }> };
    expect(capabilities.operations).toContain("set_direction");
    expect(capabilities.operationRestrictions.set_direction).toMatch(/layered/i);
    expect(capabilities.kinds.flow!.supportedOperations).toContain("set_direction");
    expect(capabilities.kinds.sequence!.supportedOperations).not.toContain("set_direction");
  });
});
