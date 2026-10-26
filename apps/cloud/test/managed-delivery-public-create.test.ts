import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { database, alice, bob } from './helpers/database.ts';
import type { User } from '../src/env.ts';
import { createDiagram, access, sourceRevision, saveDiagram, setShare } from '../src/diagrams.ts';
import { captureSnapshot, deleteSnapshot } from '../src/render-snapshots.ts';
import { createTeam } from '../src/teams.ts';
import { teamSpace } from '../src/spaces.ts';
import { ManagedDelivery, createManagedDelivery, listManagedDeliveries, getManagedDelivery, revokeManagedDelivery, readManagedDeliveryArtifact } from '../src/managed-deliveries.ts';
import { drainDeliveryCleanup } from '../src/delivery-cleanup.ts';
import { readSvgSource } from '@dg/export/source';
import { base64url, sha256, randomToken } from '../src/crypto.ts';
import { readDeliveryKeyring, decryptDeliveryToken } from '../src/delivery-crypto.ts';

let harness: Awaited<ReturnType<typeof database>>;
let baseBucket: any;
const carol: User = { id: 'carol', email: 'carol@example.test', name: 'Carol', avatarUrl: null };
const dummyKey = base64url(new Uint8Array(32).fill(7));

beforeAll(async () => {
  harness = await database({ teamAccess: true });
  baseBucket = harness.env.BUCKET;
  await harness.env.DB.prepare('INSERT INTO users VALUES (?,?,?,?,NULL,0,0)').bind(carol.id, carol.id, carol.email, carol.name).run();
  harness.env.DELIVERY_TOKEN_KEYS = JSON.stringify({ '1': dummyKey });
  harness.env.DELIVERY_TOKEN_KEY_VERSION = '1';
});
afterAll(async () => harness?.close());
beforeEach(async () => {
  await harness.env.DB.batch([
    harness.env.DB.prepare('DELETE FROM delivery_cleanup'),
    harness.env.DB.prepare('DELETE FROM managed_deliveries'),
    harness.env.DB.prepare('DELETE FROM audit_log'),
    harness.env.DB.prepare('DELETE FROM idempotency_keys'),
    harness.env.DB.prepare('DELETE FROM render_snapshots'),
    harness.env.DB.prepare('DELETE FROM diagrams'),
    harness.env.DB.prepare('DELETE FROM teams'),
    harness.env.DB.prepare('DELETE FROM team_members'),
    harness.env.DB.prepare('DELETE FROM account_daily_usage'),
  ]);
  harness.env.DELIVERY_TOKEN_KEYS = JSON.stringify({ '1': dummyKey });
  harness.env.DELIVERY_TOKEN_KEY_VERSION = '1';
});

async function status(promise: Promise<unknown>): Promise<number | 'ok'> {
  try { await promise; return 'ok'; } catch (error) { return (error as { status: number }).status; }
}

async function makeCapture(space = 'u:alice', creator = alice) {
  const model = await createDiagram(harness.env, creator, space, 'model.dg', 'model\nservice api "Old"');
  const view = await createDiagram(harness.env, creator, space, 'view.dg', 'architecture\nuse ./model.dg\nshow api');
  const viewRow = await access(harness.env, creator, view.id, 'read');
  const pin = await captureSnapshot(harness.env, creator, view.id, 'light');
  await setShare(harness.env, creator, view.id, true);
  return { model, view, viewRow, pin, revision: sourceRevision(viewRow) };
}

async function countRows(env: any, sql: string, binds: any[] = []): Promise<number> {
  const row = await env.DB.prepare(sql).bind(...binds).first<{ c: number }>();
  return row?.c ?? 0;
}

it('requires acknowledgePublic true for public and rejects private ack true', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: false, expectedRevision: revision }))).toBe(400);
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', expectedRevision: revision }))).toBe(400);
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'private', acknowledgePublic: true, expectedRevision: revision }))).toBe(400);
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', acknowledgePublic: true, expectedRevision: revision }))).toBe(400);
});

it('disabled parent prevents public creation without writes', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  await env.DB.prepare("UPDATE diagrams SET share_token = NULL WHERE id = ?").bind(view.id).run();
  const beforeRows = await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries');
  const beforeAudit = await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log');
  const beforeReceipts = await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys');
  let puts = 0;
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET = new Proxy(env.BUCKET, { get(target, prop, receiver) { if (prop === 'put') return (...args: any[]) => { puts++; return origPut(...args); }; return Reflect.get(target, prop, receiver); } }) as any;
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision }))).not.toBe('ok');
  env.BUCKET = { get: env.BUCKET.get, put: origPut, delete: env.BUCKET.delete } as any;
  expect(puts).toBe(0);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries')).toBe(beforeRows);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log')).toBe(beforeAudit);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys')).toBe(beforeReceipts);
});

it('malformed or missing keys return 503 before snapshot bytes or copy', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  for (const keys of [undefined, '{']) {
    env.DELIVERY_TOKEN_KEYS = keys as any;
    let reads = 0;
    let puts = 0;
    const origGet = env.BUCKET.get.bind(env.BUCKET);
    const origPut = env.BUCKET.put.bind(env.BUCKET);
    env.BUCKET = new Proxy(env.BUCKET, { get(target, prop, receiver) { if (prop === 'get') return (k: any) => { reads++; return origGet(k); }; if (prop === 'put') return (...args: any[]) => { puts++; return origPut(...args); }; return Reflect.get(target, prop, receiver); } }) as any;
    expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision }))).toBe(503);
    env.BUCKET = { get: origGet, put: origPut, delete: env.BUCKET.delete } as any;
    expect(reads).toBe(0);
    expect(puts).toBe(0);
  }
  env.DELIVERY_TOKEN_KEYS = JSON.stringify({ '1': dummyKey });
  env.DELIVERY_TOKEN_KEY_VERSION = '1';
});

it('private creation works without delivery keys', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  env.DELIVERY_TOKEN_KEYS = undefined as any;
  env.DELIVERY_TOKEN_KEY_VERSION = undefined as any;
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  expect(delivery.audience).toBe('private');
  expect(delivery.expiresAt).toBeNull();
  env.DELIVERY_TOKEN_KEYS = JSON.stringify({ '1': dummyKey });
  env.DELIVERY_TOKEN_KEY_VERSION = '1';
});

it('public expiry defaults to 7 days and bounds 1 and 30', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const now = Date.now();
  const def = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'D', audience: 'public', acknowledgePublic: true, expectedRevision: revision });
  expect(def.expiresAt).toBeGreaterThan(now + 6 * 86400000);
  expect(def.expiresAt).toBeLessThan(now + 8 * 86400000);
  const d1 = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'A', audience: 'public', acknowledgePublic: true, expiresInDays: 1, expectedRevision: revision });
  expect(d1.expiresAt).toBeGreaterThan(now + 0);
  expect(d1.expiresAt!).toBeLessThanOrEqual(now + 1 * 86400000 + 5000);
  await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'B', audience: 'public', acknowledgePublic: true, expiresInDays: 30, expectedRevision: revision });
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'X', audience: 'public', acknowledgePublic: true, expiresInDays: 0, expectedRevision: revision }))).toBe(400);
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Y', audience: 'public', acknowledgePublic: true, expiresInDays: 31, expectedRevision: revision }))).toBe(400);
});

it('stores only encrypted token hash and envelope, decryptable by owner key', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision, idempotencyKey: 'pubmeta' });
  const row = await env.DB.prepare('SELECT token_hash, token_envelope, parent_share_hash FROM managed_deliveries WHERE id = ?').bind(delivery.id).first<{ token_hash: string; token_envelope: string; parent_share_hash: string }>();
  expect(row!.token_hash).toBeTruthy();
  expect(row!.token_envelope).toBeTruthy();
  expect(row!.parent_share_hash).toBeTruthy();
  const keyring = await readDeliveryKeyring(env);
  const envelope = JSON.parse(row!.token_envelope);
  const token = await decryptDeliveryToken(keyring, envelope, { publicationId: delivery.id, diagramId: view.id });
  expect(token).toHaveLength(43);
  expect(await sha256(token)).toBe(row!.token_hash);
  const json = JSON.stringify(delivery);
  expect(json).not.toContain(token);
  expect(json).not.toContain('http');
  expect(json).not.toContain('artifact');
  const audit = await env.DB.prepare("SELECT context_json FROM audit_log WHERE operation = 'delivery-create'").all<{ context_json: string }>();
  for (const r of audit.results) {
    expect(r.context_json).not.toContain(token);
    expect(r.context_json).not.toContain('http');
  }
  const receipt = await env.DB.prepare('SELECT result_json FROM idempotency_keys').first<{ result_json: string }>();
  expect(receipt!.result_json).toContain('deliveryId');
  expect(receipt!.result_json).not.toContain(token);
});

it('binds live parent share hash', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const shareToken = (await env.DB.prepare('SELECT share_token FROM diagrams WHERE id = ?').bind(view.id).first<{ share_token: string }>())!.share_token;
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision });
  const row = await env.DB.prepare('SELECT parent_share_hash FROM managed_deliveries WHERE id = ?').bind(delivery.id).first<{ parent_share_hash: string }>();
  expect(row!.parent_share_hash).toBe(await sha256(shareToken));
});

it('dependency denial happens before R2 put', async () => {
  const { env } = harness;
  const { view, pin, revision, model } = await makeCapture();
  await env.DB.prepare("UPDATE diagrams SET space='u:bob' WHERE id=?").bind(model.id).run();
  let puts = 0;
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET = new Proxy(env.BUCKET, { get(target, prop, receiver) { if (prop === 'put') return (...args: any[]) => { puts++; return origPut(...args); }; return Reflect.get(target, prop, receiver); } }) as any;
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision }))).not.toBe('ok');
  env.BUCKET = { get: env.BUCKET.get, put: origPut, delete: env.BUCKET.delete } as any;
  expect(puts).toBe(0);
});

it('share change during put returns 409 and cleans candidate', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  let artifactKey = '';
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET.put = async (key: string, value: any, opts: any) => {
    artifactKey = key;
    await env.DB.prepare("UPDATE diagrams SET share_token = 'changed' WHERE id = ?").bind(view.id).run();
    return origPut(key, value, opts);
  };
  const beforeAudit = await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log');
  const beforeReceipts = await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys');
  const beforeRows = await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries');
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision }))).toBe(409);
  env.BUCKET.put = origPut;
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries')).toBe(beforeRows);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log')).toBe(beforeAudit);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys')).toBe(beforeReceipts);
  expect(await env.BUCKET.get(artifactKey)).toBeNull();
});

it('idempotent replay after parent disable or key removal returns fresh metadata without R2', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const first = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision, idempotencyKey: 'replaypub' });
  // disable parent
  await env.DB.prepare("UPDATE diagrams SET share_token = NULL WHERE id = ?").bind(view.id).run();
  let reads = 0;
  let writes = 0;
  const origGet = env.BUCKET.get.bind(env.BUCKET);
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET = new Proxy(env.BUCKET, { get(target, prop, receiver) { if (prop === 'get') return (k: any) => { reads++; return origGet(k); }; if (prop === 'put') return (...args: any[]) => { writes++; return origPut(...args); }; return Reflect.get(target, prop, receiver); } }) as any;
  const replayed = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision, idempotencyKey: 'replaypub' });
  env.BUCKET = { get: origGet, put: origPut, delete: env.BUCKET.delete } as any;
  expect(replayed.id).toBe(first.id);
  expect(reads).toBe(0);
  expect(writes).toBe(0);
  const json = JSON.stringify(replayed);
  expect(json).not.toContain('token');
});

it('concurrent public same key elects one winner', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  let puts = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET.put = async (key: string, value: any, opts: any) => {
    puts++;
    if (puts === 1) await gate;
    else if (puts === 2) release();
    return origPut(key, value, opts);
  };
  const results = await Promise.allSettled([
    createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision, idempotencyKey: 'concpub' }),
    createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision, idempotencyKey: 'concpub' }),
  ]);
  env.BUCKET.put = origPut;
  expect(results[0].status).toBe('fulfilled');
  expect(results[1].status).toBe('fulfilled');
  const first = (results[0] as any).value;
  const second = (results[1] as any).value;
  expect(second.id).toBe(first.id);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries')).toBe(1);
  expect(await countRows(env, "SELECT COUNT(*) AS c FROM audit_log WHERE operation = 'delivery-create'")).toBe(1);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys')).toBe(1);
  await drainDeliveryCleanup(env, { now: Date.now() + 61000, limit: 10 });
  const listed = await baseBucket.list({ prefix: `renders/${view.id}/deliveries/` });
  expect(listed.objects).toHaveLength(1);
});