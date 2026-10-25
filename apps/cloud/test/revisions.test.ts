import { createRequire } from "node:module";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDiagram, saveDiagram as persistDiagram, access, sourceRevision, readCurrent, type DiagramRow, RevisionConflictError, semanticDiff } from "../src/diagrams.ts";
import { accountSummary } from "../src/accounts.ts";
import type { Env, User } from "../src/env.ts";

const require = createRequire(realpathSync(resolve(__dirname, "../node_modules/wrangler/package.json")));
const { Miniflare } = require("miniflare");

const user: User = { id: "alice", email: "alice@example.test", name: "Alice", avatarUrl: null };

async function saveDiagram(env: Env, actor: User, id: string, source: string, version: unknown, checkpoint = false, revision?: unknown, idempotencyKey?: unknown) {
  return persistDiagram(env, actor, id, source, version, checkpoint, revision ?? sourceRevision(await access(env, actor, id, "write")), idempotencyKey);
}

let mf: any;
let env: Env;

beforeAll(async () => {
  mf = new Miniflare({
    workers: [
      {
        config: {
          name: "revisions",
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

describe("revision preconditions", () => {
  it("returns a structured 409 with a semantic diff on a stale revision", async () => {
    const row = await createDiagram(env, user, "u:alice", "source.dg", 'model "first"\nservice a "A"');
    const first = await saveDiagram(env, user, row.id, 'model "second"\nservice a "A"\nservice b "B"', 1);
    await expect(saveDiagram(env, user, row.id, 'model "third"', 1, false, row.revision)).rejects.toMatchObject({
      status: 409,
      code: "REVISION_CONFLICT",
      currentRevision: first.revision,
      currentVersion: first.version,
    });
  });

  it("does not expose source text in conflict diagnostics", async () => {
    const row = await createDiagram(env, user, "u:alice", "secret.dg", 'model "Secret"\nservice a "Sensitive label"');
    const error = await saveDiagram(env, user, row.id, 'model "Other"\nservice a "A"', 2, false, row.revision).catch((e) => e);
    expect(error).toBeInstanceOf(RevisionConflictError);
    expect(JSON.stringify(error)).not.toContain("Sensitive label");
    expect(error.diff).toBeDefined();
  });

  it("keeps unchanged saves free of charge", async () => {
    const row = await createDiagram(env, user, "u:alice", "source.dg", 'model "first"');
    const revision = sourceRevision(await access(env, user, row.id, "write"));
    await saveDiagram(env, user, row.id, 'model "first"', row.version, false, revision);
    expect((await accountSummary(env, user)).usage.savedEdits.used).toBe(0);
  });

  it("audits every write attempt without storing source", async () => {
    const row = await createDiagram(env, user, "u:alice", "source.dg", 'flow "first"');
    const revision = sourceRevision(await access(env, user, row.id, "write"));
    await saveDiagram(env, user, row.id, 'flow "second"', row.version, false, revision);
    const audit = await env.DB.prepare("SELECT * FROM audit_log WHERE resource = ? ORDER BY created_at DESC").bind(row.id).all<any>();
    expect(audit.results.length).toBeGreaterThanOrEqual(1);
    for (const entry of audit.results) {
      expect(entry.actor).toBe(user.id);
      expect(entry.result).toBeDefined();
      expect(JSON.stringify(entry)).not.toContain("flow ");
    }
  });

  it("honours idempotency keys for creates", async () => {
    const first = await createDiagram(env, user, "u:alice", "source.dg", "flow", "key-1");
    const second = await createDiagram(env, user, "u:alice", "source.dg", "flow", "key-1");
    expect(second.id).toBe(first.id);
    expect((await accountSummary(env, user)).usage.newDiagrams.used).toBe(1);
  });

  it("honours idempotency keys for updates", async () => {
    const row = await createDiagram(env, user, "u:alice", "source.dg", 'flow "first"');
    const revision = sourceRevision(await access(env, user, row.id, "write"));
    const first = await saveDiagram(env, user, row.id, 'flow "second"', row.version, false, revision, "update-1");
    const second = await saveDiagram(env, user, row.id, 'flow "second"', row.version, false, revision, "update-1");
    expect(second.revision).toBe(first.revision);
    expect((await accountSummary(env, user)).usage.savedEdits.used).toBe(1);
  });

  it("rejects writes from viewers before reaching conflict logic", async () => {
    await env.DB.prepare("INSERT OR IGNORE INTO users VALUES ('bob','bob','bob@example.test','Bob',NULL,0,0)").run();
    await env.DB.prepare("INSERT OR REPLACE INTO account_plan_assignments(user_id,plan_id) VALUES ('alice','contact'),('bob','contact')").run();
    await env.DB.prepare("INSERT OR IGNORE INTO teams VALUES ('team','Team','alice',0)").run();
    await env.DB.prepare("INSERT OR REPLACE INTO team_members VALUES ('team','alice','owner',0),('team','bob','viewer',0)").run();
    const bob: User = { id: "bob", email: "bob@example.test", name: "Bob", avatarUrl: null };
    const row = await createDiagram(env, user, "t:team", "team.dg", "flow");
    await expect(saveDiagram(env, bob, row.id, 'flow "changed"', 1)).rejects.toMatchObject({ status: 403 });
  });
});

describe("semantic diff", () => {
  it("reports added and removed nodes", async () => {
    const before = 'model "Before"\nservice a "A"\nservice b "B"\na -> b';
    const after = 'model "After"\nservice a "A"\nservice c "C"\na -> c';
    const row = await createDiagram(env, user, "u:alice", "diff.dg", before);
    const diff = await semanticDiff(env, "u:alice", "diff.dg", before, after);
    expect(diff).toBeDefined();
    expect(diff!.nodes.added.map((n) => n.id)).toContain("c");
    expect(diff!.nodes.removed.map((n) => n.id)).toContain("b");
    expect(diff!.edges.added.length + diff!.edges.removed.length).toBeGreaterThan(0);
  });

  it("returns undefined when either side does not compile", async () => {
    const row = await createDiagram(env, user, "u:alice", "bad.dg", "model");
    expect(await semanticDiff(env, "u:alice", "bad.dg", "model", "not a kind")).toBeUndefined();
  });
});

describe('concurrent idempotency receipts', () => {
 it('returns one result and charges once when two identical create requests overlap', async () => {
   const results = await Promise.all([
     createDiagram(env, user, 'u:alice', 'same.dg', 'flow', 'same-request'),
     createDiagram(env, user, 'u:alice', 'same.dg', 'flow', 'same-request'),
   ]);
   expect(results[0]!.id).toBe(results[1]!.id);
   expect((await accountSummary(env, user)).usage.newDiagrams.used).toBe(1);
 });
 it('rolls back a concurrent request that reuses a key with different input', async () => {
   const results = await Promise.allSettled([
     createDiagram(env, user, 'u:alice', 'one.dg', 'flow', 'one-key'),
     createDiagram(env, user, 'u:alice', 'two.dg', 'flow', 'one-key'),
   ]);
   expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
   expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
   expect((await accountSummary(env, user)).usage.newDiagrams.used).toBe(1);
 });
});
it('commits conditional update receipts atomically during overlapping retries', async () => {
 const row = await createDiagram(env,user,'u:alice','retry-update.dg','flow');
 const results = await Promise.all([
   persistDiagram(env,user,row.id,'flow "New"',row.version,true,row.revision,'retry-update'),
   persistDiagram(env,user,row.id,'flow "New"',row.version,true,row.revision,'retry-update'),
 ]);
 expect(results[0]!.revision).toBe(results[1]!.revision);
 expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(1);
});
it('allows reuse after a retry receipt expires', async () => {
 await createDiagram(env,user,'u:alice','old-retry.dg','flow','expired-key');
 await env.DB.prepare("UPDATE idempotency_keys SET expires_at=0 WHERE key='expired-key'").run();
 const next=await createDiagram(env,user,'u:alice','new-retry.dg','flow','expired-key');
 expect(next.name).toBe('new-retry.dg');
 expect((await accountSummary(env,user)).usage.newDiagrams.used).toBe(2);
});
