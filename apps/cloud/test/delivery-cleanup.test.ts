import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { database, alice } from './helpers/database.ts';
import { drainDeliveryCleanup, trackDeliveryCandidate, isDeliveryArtifactReferenced } from '../src/delivery-cleanup.ts';
import { createDiagram } from '../src/diagrams.ts';

let harness: Awaited<ReturnType<typeof database>>;
beforeAll(async () => { harness = await database(); });
afterAll(async () => harness?.close());
beforeEach(async () => {
  await harness.env.DB.batch([
    harness.env.DB.prepare('DELETE FROM delivery_cleanup'),
    harness.env.DB.prepare('DELETE FROM managed_deliveries'),
  ]);
});

it('tracks candidate before external work and keeps pending intent', async () => {
  const { env } = harness;
  const id = await trackDeliveryCandidate(env, 'renders/test/candidate.svg', null, 'candidate', 0);
  expect(id).toBeTruthy();
  const row = await env.DB.prepare("SELECT status FROM delivery_cleanup WHERE id = ?").bind(id).first<{status:string}>();
  expect(row?.status).toBe('pending');
});

it('failed delete remains pending and retries successfully', async () => {
  const { env } = harness;
  await env.BUCKET.put('renders/test/fail.svg', 'x');
  await trackDeliveryCandidate(env, 'renders/test/fail.svg', null, 'candidate', 0);
  const origDelete = env.BUCKET.delete.bind(env.BUCKET);
  const bucket = new Proxy(env.BUCKET, { get(target, prop, receiver) { if (prop === 'delete') return async () => { throw new Error('boom'); }; return Reflect.get(target, prop, receiver); } });
  (env as any).BUCKET = bucket;
  const first = await drainDeliveryCleanup(env, { limit: 10 });
  (env as any).BUCKET = { get: (env as any).BUCKET.get, put: (env as any).BUCKET.put, delete: origDelete } as any;
  expect(first.failed).toBeGreaterThan(0);
  const pending = await env.DB.prepare("SELECT COUNT(*) AS c FROM delivery_cleanup WHERE status IN ('pending','claimed')").first<{c:number}>();
  expect(pending?.c).toBeGreaterThan(0);
  const second = await drainDeliveryCleanup(env, { limit: 10 });
  expect(second.deleted).toBeGreaterThan(0);
  const obj = await env.BUCKET.get('renders/test/fail.svg');
  expect(obj).toBeNull();
});

it('bounded drain respects limit', async () => {
  const { env } = harness;
  for (let i = 0; i < 5; i++) {
    await env.BUCKET.put(`renders/test/b${i}.svg`, 'x');
    await trackDeliveryCandidate(env, `renders/test/b${i}.svg`, null, 'candidate', 0);
  }
  const result = await drainDeliveryCleanup(env, { limit: 2 });
  expect(result.processed).toBeLessThanOrEqual(2);
});

it('active reference protects artifact', async () => {
  const { env } = harness;
  const key = 'renders/test/active.svg';
  await env.BUCKET.put(key, 'x');
  const d = await createDiagram(env, alice, 'u:alice', 'd.dg', 'x');
  await trackDeliveryCandidate(env, key, null, 'candidate', 0);
  await env.DB.prepare(`INSERT INTO managed_deliveries (id, diagram_id, space, created_by, snapshot_id, snapshot_revision, renderer_version, label, audience, lifecycle, generation, created_at, updated_at, refreshed_at, expires_at, artifact_key, artifact_sha256, artifact_byte_count, token_hash, token_envelope, parent_share_hash) VALUES (?,?,?,?,?,?,?,?,'private','active',1,?,?,?,?,?,?,?,NULL,NULL,NULL)`).bind(
    crypto.randomUUID(), d.id, 'u:alice', 'alice', null, 'rev', 'rv', 'L', Date.now(), Date.now(), Date.now(), null, key, 'sha', 1
  ).run();
  const result = await drainDeliveryCleanup(env, { limit: 10 });
  expect(result.skipped).toBeGreaterThan(0);
  const obj = await env.BUCKET.get(key);
  expect(obj).not.toBeNull();
});

it('grace period delays candidate deletion', async () => {
  const { env } = harness;
  const key = 'renders/test/grace.svg';
  await env.BUCKET.put(key, 'x');
  await trackDeliveryCandidate(env, key, null, 'candidate', 60_000);
  const immediate = await drainDeliveryCleanup(env, { limit: 10 });
  expect(immediate.deleted).toBe(0);
  const obj = await env.BUCKET.get(key);
  expect(obj).not.toBeNull();
});