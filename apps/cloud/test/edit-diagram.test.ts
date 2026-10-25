import { accountSummary } from "../src/accounts.ts";
import { createRequire } from "node:module";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createCloudServer } from "../src/mcp.ts";
import { readCurrent, createDiagram, access, type DiagramSummary } from "../src/diagrams.ts";
import type { Env, User } from "../src/env.ts";

vi.mock("../src/engine.ts", () => ({ renderRaster: vi.fn(), viewerPng: vi.fn(async () => new Uint8Array([1,2,3])) }));

const require = createRequire(realpathSync(resolve(__dirname, "../node_modules/wrangler/package.json")));
const { Miniflare } = require("miniflare");

const user: User = { id: "alice", email: "alice@example.test", name: "Alice", avatarUrl: null };

let mf: any;
let env: Env;

async function setupMcp(actor: User = user): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createCloudServer(env, actor).connect(serverSide);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientSide);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ isError?: boolean; content: { type: string; text?: string }[] }> {
  return (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { type: string; text?: string }[] };
}

function json(result: { content: { type: string; text?: string }[] }): Record<string, unknown> {
  return JSON.parse(result.content[0]!.text!) as Record<string, unknown>;
}

beforeAll(async () => {
  mf = new Miniflare({
    workers: [
      {
        config: {
          name: "edit-diagram",
          compatibilityDate: "2026-10-01",
          env: { DB: { type: "d1", id: "test" }, BUCKET: { type: "r2", name: "sources" } },
          manifest: { mainModule: "index.js", modules: { "index.js": { type: "esm", contents: "export default {fetch(){return new Response(\"ok\")}}" } } },
        },
      },
    ],
  });
  const DB = await mf.getD1Database("DB");
  const BUCKET = await mf.getR2Bucket("BUCKET");
  for (const file of readdirSync(resolve(__dirname, "../migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const sql = readFileSync(resolve(__dirname, "../migrations", file), "utf8");
    const statements = sql.replace(/^--.*$/gm, "").match(/\s*CREATE TRIGGER[\s\S]*?^END;|(?:[^;]+;)/gm) ?? [];
    for (const statement of statements) await DB.prepare(statement).run();
  }
  await DB.prepare("INSERT INTO users VALUES ('alice','alice','alice@example.test','Alice',NULL,0,0)").run();
  env = { DB, BUCKET, JOBS: { send: async () => {}, sendBatch: async () => {} } } as unknown as Env;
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

describe("remote MCP edit_diagram", () => {
  it("applies all supported operations and saves a new version", async () => {
    const row = await createDiagram(env, user, "u:alice", "model.dg", 'model "Shop"\nservice api "API"\nstore db "DB"');
    const revision = row.revision;
    const client = await setupMcp();

    const result = json(
      await call(client, "edit_diagram", {
        diagramId: row.id,
        expectedRevision: revision,
        operations: [
          { op: "add_node", id: "worker", type: "worker", label: "Worker" },
          { op: "connect", from: "api", to: "db", arrow: "->>", label: "queries" },
          { op: "set_label", id: "api", label: "Public API" },
          { op: "set_attr", id: "worker", key: "icon", value: "aws-lambda" },
          { op: "pin", id: "api", x: 10, y: 20 },
        ],
      }),
    );

    expect(result.saved).toBe("model.dg");
    expect(result.version).toBe(2);
    expect(result.revision).not.toBe(revision);
    const source = result.source as string;
    expect(source).toContain('service api "Public API"');
    expect(source).toContain('worker worker "Worker"');
    expect(source).toContain("icon=aws-lambda");
    expect(source).toContain("api ->> db \"queries\"");
    expect(source).toContain("pin api 10 20");

    const audit = await env.DB.prepare("SELECT * FROM audit_log WHERE resource = ? AND operation = 'edit'").bind(row.id).all<any>();
    expect(audit.results.length).toBe(1);
    expect(audit.results[0]!.result).toBe("success");
    expect(JSON.stringify(audit.results[0]!)).not.toContain("Public API");
  });

  it("removes nodes, renames, disconnects and unpins", async () => {
    const source = 'model "Shop"\nservice api\nservice worker\napi -> worker\nworker -> api\n';
    const row = await createDiagram(env, user, "u:alice", "model.dg", source);
    const revision = row.revision;
    const client = await setupMcp();

    const result = json(
      await call(client, "edit_diagram", {
        diagramId: row.id,
        expectedRevision: revision,
        operations: [
          { op: "remove", id: "worker" },
          { op: "rename", id: "api", to: "gateway" },
          { op: "unpin" },
        ],
      }),
    );

    expect(result.version).toBe(2);
    const edited = result.source as string;
    expect(edited).toContain("service gateway");
    expect(edited).not.toContain("service worker");
    expect(edited).not.toContain("api -> worker");
    expect(edited).not.toContain("@layout");
  });

  it("edits ER and class fields", async () => {
    const source = "er\n\ntable users {\n  id uuid pk\n}\ntable orgs {\n  id uuid pk\n}\n";
    const row = await createDiagram(env, user, "u:alice", "schema.dg", source);
    const revision = row.revision;
    const client = await setupMcp();

    const result = json(
      await call(client, "edit_diagram", {
        diagramId: row.id,
        expectedRevision: revision,
        operations: [
          { op: "add_field", id: "users", field: "org_id uuid fk" },
          { op: "connect", from: "users", to: "orgs", arrow: "}o--||" },
          { op: "remove_field", id: "users", name: "org_id" },
        ],
      }),
    );

    expect(result.version).toBe(2);
    const edited = result.source as string;
    expect(edited).toContain("users }o--|| orgs");
    expect(edited).not.toContain("org_id");
  });

  it("returns structured diagnostics and does not persist invalid edits", async () => {
    const row = await createDiagram(env, user, "u:alice", "model.dg", 'model "Shop"\nservice api');
    const revision = row.revision;
    const client = await setupMcp();

    const result = await call(client, "edit_diagram", {
      diagramId: row.id,
      expectedRevision: revision,
      operations: [{ op: "add_node", id: "x", type: "table" }],
    });

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("EDIT_INVALID");

    const after = await access(env, user, row.id, "read");
    expect(after.source_key).toBe(revision);
    expect(after.version).toBe(1);
  });

  it("returns 409 with safe retry guidance on a stale revision", async () => {
    const row = await createDiagram(env, user, "u:alice", "model.dg", 'model "First"\nservice api');
    const staleRevision = row.revision;
    // Make a concurrent edit through the persistence layer.
    await access(env, user, row.id, "write");
    const updated = await createDiagram(env, user, "u:alice", "stale.dg", 'model "Second"\nservice api\nservice worker');
    // Actually save a real update to row.
    const { saveDiagram } = await import("../src/diagrams.ts");
    const current = await access(env, user, row.id, "write");
    const saved = await saveDiagram(env, user, row.id, 'model "Second"\nservice api\nservice worker', current.version, false, staleRevision);

    const client = await setupMcp();
    const result = await call(client, "edit_diagram", {
      diagramId: row.id,
      expectedRevision: staleRevision,
      operations: [{ op: "set_label", id: "api", label: "X" }],
    });

    expect(result.isError).toBe(true);
    const text = result.content[0]!.text!;
    expect(text).toContain("409");
    expect(text).toContain("REVISION_CONFLICT");
    expect(text).toContain("currentRevision");
    expect(text).toContain("currentVersion");
    expect(text).toContain(saved.revision);
  });

  it("rejects edits from viewers before reaching conflict logic", async () => {
    await env.DB.prepare("INSERT OR IGNORE INTO users VALUES ('bob','bob','bob@example.test','Bob',NULL,0,0)").run();
    await env.DB.prepare("INSERT OR REPLACE INTO account_plan_assignments(user_id,plan_id) VALUES ('alice','contact'),('bob','contact')").run();
    await env.DB.prepare("INSERT OR IGNORE INTO teams VALUES ('team','Team','alice',0)").run();
    await env.DB.prepare("INSERT OR REPLACE INTO team_members VALUES ('team','alice','owner',0),('team','bob','viewer',0)").run();
    const bob: User = { id: "bob", email: "bob@example.test", name: "Bob", avatarUrl: null };

    const row = await createDiagram(env, user, "t:team", "team.dg", "model\nservice api");
    const client = await setupMcp(bob);

    const result = await call(client, "edit_diagram", {
      diagramId: row.id,
      expectedRevision: row.revision,
      operations: [{ op: "set_label", id: "api", label: "X" }],
    });

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("403");
  });

  it("preserves comments through edits", async () => {
    const source = 'model "Shop"\n# the public api\nservice api "API"\n# data store\nstore db "DB"\n';
    const row = await createDiagram(env, user, "u:alice", "model.dg", source);
    const revision = row.revision;
    const client = await setupMcp();

    const result = json(
      await call(client, "edit_diagram", {
        diagramId: row.id,
        expectedRevision: revision,
        operations: [{ op: "add_node", id: "worker", type: "worker", label: "Worker" }],
      }),
    );

    const edited = result.source as string;
    expect(edited).toContain("# the public api");
    expect(edited).toContain("# data store");
    expect(edited).toContain('worker worker "Worker"');
  });

  it("keeps stable IDs when renaming", async () => {
    const source = 'model "Shop"\nservice api\napi -> db\n';
    const row = await createDiagram(env, user, "u:alice", "model.dg", source);
    const revision = row.revision;
    const client = await setupMcp();

    const result = json(
      await call(client, "edit_diagram", {
        diagramId: row.id,
        expectedRevision: revision,
        operations: [{ op: "rename", id: "api", to: "gateway" }],
      }),
    );

    const edited = result.source as string;
    expect(edited).toContain("service gateway");
    expect(edited).toContain("gateway -> db");
  });
});

describe("remote MCP get_capabilities", () => {
  it("reports per-kind operation restrictions", async () => {
    const client = await setupMcp();
    const result = json(await call(client, "get_capabilities"));

    expect(result.operations).toContain("add_node");
    expect(result.operations).toContain("connect");
    expect(result.globalRestrictions).toMatchObject({ maxOperationsPerEdit: 100 });

    const kinds = result.kinds as Record<string, Record<string, unknown>>;
    expect(kinds.model!.supportedOperations).toContain("connect");
    expect(kinds.model!.supportedOperations).toContain("pin");
    expect(kinds.model!.supportedOperations).not.toContain("add_field");

    expect(kinds.er!.supportedOperations).toContain("add_field");
    expect(kinds.er!.supportedOperations).toContain("connect");
    expect(kinds.er!.supportsFields).toBe(true);

    expect(kinds.mindmap!.supportedOperations).not.toContain("connect");
    expect(kinds.mindmap!.supportsConnect).toBe(false);

    expect(kinds.sequence!.supportedOperations).not.toContain("pin");
    expect(kinds.sequence!.supportsPins).toBe(false);

    expect(kinds.chart!.supportedOperations).toContain("set_series");
  });
});


describe("remote candidate previews", () => {
  it("exposes a source-free preview with a semantic diff and leaves saved source/usage unchanged", async () => {
    const row = await createDiagram(env, user, "u:alice", "preview.dg", 'flow\nstep a "Before"');
    const client = await setupMcp();
    const result = await call(client, "preview_changes", { diagramId: row.id, expectedRevision: row.revision, operations: [{ op: "set_label", id: "a", label: "After" }], format: "svg" });
    expect(result.isError).not.toBe(true);
    const preview = json(result);
    expect(preview.saved).toBe(false);
    expect(preview.svg).not.toContain("dg-source");
    expect(preview.diff).toMatchObject({ nodes: { changed: [{ id: "a", type: "step" }] } });
    expect((await accountSummary(env, user)).usage.savedEdits.used).toBe(0);
    expect(await readCurrent(env, await access(env, user, row.id, "read"))).toContain("Before");
    const quality = json(await call(client, "quality_report", { diagramId: row.id, preset: "github-readme-dark" }));
    expect(quality.qualityReport).toMatchObject({ target: { name: "github" } });
  });
});
