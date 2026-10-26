import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { database, alice } from './helpers/database.ts';
import { drainDeliveryCleanup, trackDeliveryCandidate, claimDeliveryCandidate, DELIVERY_CLEANUP_RECHECK_MS } from '../src/delivery-cleanup.ts';
import { createDiagram, access, sourceRevision } from '../src/diagrams.ts';
import { captureSnapshot } from '../src/render-snapshots.ts';
import { createManagedDelivery, cleanupCandidate } from '../src/managed-deliveries.ts';

let harness: Awaited<ReturnType<typeof database>>;
beforeAll(async () => { harness = await database(); });
afterAll(async () => harness?.close());
beforeEach(async () => {
  await harness.env.DB.batch([
    harness.env.DB.prepare('DELETE FROM delivery_cleanup'),
    harness.env.DB.prepare('DELETE FROM managed_deliveries'),
    harness.env.DB.prepare('DELETE FROM audit_log'),
    harness.env.DB.prepare('DELETE FROM idempotency_keys'),
    harness.env.DB.prepare('DELETE FROM render_snapshots'),
    harness.env.DB.prepare('DELETE FROM diagrams'),
    harness.env.DB.prepare('DELETE FROM account_daily_usage'),
  ]);
});

async function makeCapture() {
  const model = await createDiagram(harness.env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
  const view = await createDiagram(harness.env, alice, 'u:alice', 'view.dg', 'architecture\nuse ./model.dg\nshow api');
  const viewRow = await access(harness.env, alice, view.id, 'read');
  const pin = await captureSnapshot(harness.env, alice, view.id, 'light');
  return { view, pin, revision: sourceRevision(viewRow) };
}

it('late API commit after candidate claim is rejected', async () => {
  const { env } = harness;
  const key = 'renders/test/late-commit.svg';
  await env.BUCKET.put(key, 'x');
  const id = await trackDeliveryCandidate(env, key, null, 'candidate', 0);
  const claimed = await claimDeliveryCandidate(env, key);
  expect(claimed).toBe(id);
  let threw = false;
  try {
    await env.DB.prepare(`INSERT INTO managed_deliveries (id, diagram_id, space, created_by, snapshot_id, snapshot_revision, renderer_version, label, audience, lifecycle, generation, created_at, updated_at, refreshed_at, expires_at, artifact_key, artifact_sha256, artifact_byte_count, token_hash, token_envelope, parent_share_hash) VALUES (?,?,?,?,?,?,?,?,'private','active',1,?,?,?,?,?,?,?,NULL,NULL,NULL)`).bind(
      crypto.randomUUID(), 'diag', 'u:alice', 'alice', null, 'rev', 'rv', 'L', Date.now(), Date.now(), Date.now(), Date.now(), key, 'sha', 1
    ).run();
  } catch {
    threw = true;
  }
  expect(threw).toBe(true);
});

it('ambiguous batch commit preserves winner under cleanup DB read failure', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  let artifactKey = '';
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  const putProxy = new Proxy(env.BUCKET, { get(target, prop, receiver) { if (prop === 'put') return async (key: string, value: any, opts: any) => { artifactKey = key; return origPut(key, value, opts); }; return Reflect.get(target, prop, receiver); } });
  (env as any).BUCKET = putProxy;
  const originalDb = env.DB;
  const origBatch = env.DB.batch.bind(env.DB);
  const origPrepare = env.DB.prepare.bind(env.DB);
  let dbDown = false;
  (env as any).DB = new Proxy(originalDb, {
    get(target, prop, receiver) {
      if (prop === 'batch') return async (stmts: any) => { const res = await origBatch(stmts); dbDown = true; throw new Error('transport wrapper'); };
      if (prop === 'prepare') return (sql: string) => { if (dbDown) throw new Error('db down'); return origPrepare(sql); };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  let thrown = false;
  try { await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'ambigrace' }); }
  catch { thrown = true; }
  expect(thrown).toBe(true);
  (env as any).DB = originalDb as any;
  (env as any).BUCKET = { get: (env as any).BUCKET.get, put: origPut, delete: (env as any).BUCKET.delete } as any;
  expect(await (env as any).BUCKET.get(artifactKey)).not.toBeNull();
  const retried = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'ambigrace' });
  expect(retried.id).toBeDefined();
  // Simulate DB read failure during drain: must not delete.
  const origPrepare2 = env.DB.prepare.bind(env.DB);
  (env as any).DB = new Proxy(env.DB, {
    get(target, prop, receiver) {
      if (prop === 'prepare') return (sql: string) => {
        if (String(sql).includes('FROM managed_deliveries WHERE artifact_key')) throw new Error('read failure');
        return origPrepare2(sql);
      };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  await drainDeliveryCleanup(env, { now: Date.now() + 120000, limit: 10 });
  (env as any).DB = originalDb as any;
  expect(await env.BUCKET.get(artifactKey)).not.toBeNull();
});

it('delayed R2 put after successful drain is reconciled', async () => {
  const { env } = harness;
  const key = 'renders/test/late-upload.svg';
  await trackDeliveryCandidate(env, key, null, 'candidate', 0);
  await drainDeliveryCleanup(env, { limit: 10 });
  expect(await env.BUCKET.get(key)).toBeNull();
  // In-flight/late R2 put materializes after cleanup completed.
  await env.BUCKET.put(key, 'late');
  expect(await env.BUCKET.get(key)).not.toBeNull();
  // The original request is gone. A later scheduled pass must reclaim it.
  const tombstone = await env.DB.prepare('SELECT reconcile_at FROM delivery_cleanup WHERE artifact_key = ?').bind(key)
    .first<{ reconcile_at: number | null }>();
  expect(tombstone?.reconcile_at).not.toBeNull();
  await drainDeliveryCleanup(env, { now: tombstone!.reconcile_at! + DELIVERY_CLEANUP_RECHECK_MS, limit: 10 });
  expect(await env.BUCKET.get(key)).toBeNull();
  const row = await env.DB.prepare("SELECT status FROM delivery_cleanup WHERE artifact_key = ?").bind(key).first<{status:string}>();
  expect(row?.status).toBe('completed');
  await expect(trackDeliveryCandidate(env, key, null, 'candidate', 0)).rejects.toThrow('delivery cleanup intent was not persisted');
});

it('failed delete keeps irrevocable fence', async () => {
  const { env } = harness;
  const key = 'renders/test/fenced.svg';
  await env.BUCKET.put(key, 'x');
  await trackDeliveryCandidate(env, key, null, 'candidate', 0);
  const origDelete = env.BUCKET.delete.bind(env.BUCKET);
  (env as any).BUCKET = new Proxy(env.BUCKET, { get(target, prop, receiver) { if (prop === 'delete') return async () => { throw new Error('boom'); }; return Reflect.get(target, prop, receiver); } });
  await drainDeliveryCleanup(env, { limit: 10 });
  (env as any).BUCKET = { get: env.BUCKET.get, put: env.BUCKET.put, delete: origDelete } as any;
  let threw = false;
  try {
    await env.DB.prepare(`INSERT INTO managed_deliveries (id, diagram_id, space, created_by, snapshot_id, snapshot_revision, renderer_version, label, audience, lifecycle, generation, created_at, updated_at, refreshed_at, expires_at, artifact_key, artifact_sha256, artifact_byte_count, token_hash, token_envelope, parent_share_hash) VALUES (?,?,?,?,?,?,?,?,'private','active',1,?,?,?,?,?,?,?,NULL,NULL,NULL)`).bind(
      crypto.randomUUID(), 'diag', 'u:alice', 'alice', null, 'rev', 'rv', 'L', Date.now(), Date.now(), Date.now(), Date.now(), key, 'sha', 1
    ).run();
  } catch {
    threw = true;
  }
  expect(threw).toBe(true);
});

it('persistence failure prevents R2 put', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const origDb = env.DB;
  const origPrepare = env.DB.prepare.bind(env.DB);
  (env as any).DB = new Proxy(env.DB, {
    get(target, prop, receiver) {
      if (prop === 'prepare') return (sql: string) => {
        if (String(sql).includes('INSERT INTO delivery_cleanup')) throw new Error('persist fail');
        return origPrepare(sql);
      };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  let puts = 0;
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  (env as any).BUCKET = new Proxy(env.BUCKET, { get(target, prop, receiver) { if (prop === 'put') return (...args: any[]) => { puts++; return origPut(...args); }; return Reflect.get(target, prop, receiver); } });
  let thrown = false;
  try { await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }); }
  catch { thrown = true; }
  (env as any).DB = origDb as any;
  (env as any).BUCKET = { get: env.BUCKET.get, put: origPut, delete: env.BUCKET.delete } as any;
  expect(thrown).toBe(true);
  expect(puts).toBe(0);
});

it('transactional promotion failure preserves pointer', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, expiresInDays: 1 });
  await env.DB.prepare('UPDATE managed_deliveries SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, d.id).run();
  const row = await env.DB.prepare('SELECT artifact_key FROM managed_deliveries WHERE id = ?').bind(d.id).first<{artifact_key:string}>();
  const key = row!.artifact_key!;
  const origBatch = env.DB.batch.bind(env.DB);
  (env as any).DB = new Proxy(env.DB, { get(target, prop, receiver) { if (prop === 'batch') return async () => { throw new Error('batch fail'); }; return Reflect.get(target, prop, receiver); } });
  await drainDeliveryCleanup(env, { limit: 10 });
  (env as any).DB = { prepare: env.DB.prepare, batch: origBatch } as any;
  const after = await env.DB.prepare('SELECT artifact_key FROM managed_deliveries WHERE id = ?').bind(d.id).first<{artifact_key:string|null}>();
  expect(after?.artifact_key).toBe(key);
});

it('cleanupCandidate preserves active published reference', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  const row = await env.DB.prepare('SELECT artifact_key FROM managed_deliveries WHERE id = ?').bind(d.id).first<{artifact_key:string}>();
  const key = row!.artifact_key!;
  await env.BUCKET.put(key, 'active');
  await expect(trackDeliveryCandidate(env, key, d.id, 'candidate', 0)).rejects.toThrow('delivery cleanup intent was not persisted');
  await cleanupCandidate(env, d.id, key);
  expect(await env.BUCKET.get(key)).not.toBeNull();
  const ref = await env.DB.prepare('SELECT artifact_key FROM managed_deliveries WHERE id = ?').bind(d.id).first<{artifact_key:string|null}>();
  expect(ref?.artifact_key).toBe(key);
});
