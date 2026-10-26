import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { database, alice } from './helpers/database.ts';
import { createDiagram, access, sourceRevision } from '../src/diagrams.ts';
import { captureSnapshot } from '../src/render-snapshots.ts';
import { createManagedDelivery, revokeManagedDelivery } from '../src/managed-deliveries.ts';
import { drainDeliveryCleanup } from '../src/delivery-cleanup.ts';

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

it('revoke queues and drains artifact deletion', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  const row = await env.DB.prepare('SELECT artifact_key FROM managed_deliveries WHERE id = ?').bind(d.id).first<{artifact_key:string}>();
  const key = row!.artifact_key!;
  await env.BUCKET.put(key, 'svg');
  // ensure key exists
  await revokeManagedDelivery(env, alice, d.id, { expectedGeneration: d.generation });
  const pending = await env.DB.prepare("SELECT COUNT(*) AS c FROM delivery_cleanup WHERE artifact_key = ?").bind(key).first<{c:number}>();
  expect(pending?.c).toBeGreaterThan(0);
  await drainDeliveryCleanup(env, { limit: 10 });
  const obj = await env.BUCKET.get(key);
  expect(obj).toBeNull();
});

it('expiry cleanup drains artifact', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, expiresInDays: 1 });
  await env.DB.prepare('UPDATE managed_deliveries SET expires_at = ?, artifact_key = artifact_key WHERE id = ?').bind(Date.now() - 1000, d.id).run();
  // ensure pointer present
  const row = await env.DB.prepare('SELECT artifact_key FROM managed_deliveries WHERE id = ?').bind(d.id).first<{artifact_key:string|null}>();
  expect(row?.artifact_key).toBeTruthy();
  await drainDeliveryCleanup(env, { limit: 10 });
  const obj = row?.artifact_key ? await env.BUCKET.get(row.artifact_key) : null;
  expect(obj).toBeNull();
});

it('ambiguous commit preserves winner and does not delete', async () => {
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
  env.DB = new Proxy(originalDb, {
    get(target, prop, receiver) {
      if (prop === 'batch') return async (stmts: any) => { const res = await origBatch(stmts); dbDown = true; throw new Error('transport wrapper'); };
      if (prop === 'prepare') return (sql: string) => { if (dbDown) throw new Error('db down'); return origPrepare(sql); };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  let thrown = false;
  try { await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'ambigkey' }); }
  catch { thrown = true; }
  expect(thrown).toBe(true);
  env.DB = originalDb as any;
  dbDown = false;
  (env as any).BUCKET = { get: (env as any).BUCKET.get, put: origPut, delete: (env as any).BUCKET.delete } as any;
  expect(await (env as any).BUCKET.get(artifactKey)).not.toBeNull();
  const retried = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'ambigkey' });
  expect(retried.id).toBeDefined();
  await drainDeliveryCleanup(env, { limit: 10 });
  expect(await (env as any).BUCKET.get(artifactKey)).not.toBeNull();
});

it('no lost intent when queue send fails', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  const row = await env.DB.prepare('SELECT artifact_key FROM managed_deliveries WHERE id = ?').bind(d.id).first<{artifact_key:string}>();
  const key = row!.artifact_key!;
  const originalJobs = env.JOBS;
  env.JOBS = { send: async () => { throw new Error('queue down'); }, sendBatch: async () => {} } as any;
  const origDelete = env.BUCKET.delete.bind(env.BUCKET);
  (env as any).BUCKET = new Proxy(env.BUCKET, { get(target, prop, receiver) { if (prop === 'delete') return async () => { throw new Error('boom'); }; return Reflect.get(target, prop, receiver); } });
  await revokeManagedDelivery(env, alice, d.id, { expectedGeneration: d.generation });
  (env as any).BUCKET = { get: env.BUCKET.get, put: env.BUCKET.put, delete: origDelete } as any;
  env.JOBS = originalJobs;
  const pending = await env.DB.prepare("SELECT COUNT(*) AS c FROM delivery_cleanup WHERE artifact_key = ? AND status='pending'").bind(key).first<{c:number}>();
  expect(pending?.c).toBeGreaterThan(0);
  await drainDeliveryCleanup(env, { limit: 10 });
  expect(await env.BUCKET.get(key)).toBeNull();
});