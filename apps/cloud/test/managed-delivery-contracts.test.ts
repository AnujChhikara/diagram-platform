import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { database, alice, bob } from './helpers/database.ts';
import type { User } from '../src/env.ts';
import { createDiagram, access, sourceRevision, saveDiagram } from '../src/diagrams.ts';
import { captureSnapshot, deleteSnapshot } from '../src/render-snapshots.ts';
import { createTeam } from '../src/teams.ts';
import { teamSpace } from '../src/spaces.ts';
import { createManagedDelivery, listManagedDeliveries, getManagedDelivery, revokeManagedDelivery, readManagedDeliveryArtifact } from '../src/managed-deliveries.ts';
import { readSvgSource, encodeSource } from '@dg/export/source';
import { sha256 } from '../src/crypto.ts';

let harness: Awaited<ReturnType<typeof database>>;
let baseBucket: any;
let originalDb: any;
const carol: User = { id: 'carol', email: 'carol@example.test', name: 'Carol', avatarUrl: null };

beforeAll(async () => {
  harness = await database({ teamAccess: true });
  baseBucket = harness.env.BUCKET;
  originalDb = harness.env.DB;
  await harness.env.DB.prepare('INSERT INTO users VALUES (?,?,?,?,NULL,0,0)').bind(carol.id, carol.id, carol.email, carol.name).run();
  await harness.env.DB.prepare('INSERT OR REPLACE INTO account_plan_assignments (user_id, plan_id) VALUES (?, ?)').bind(carol.id, 'contact').run();
});

afterAll(async () => harness?.close());

beforeEach(async () => {
  vi.restoreAllMocks();
  harness.env.BUCKET = baseBucket;
  harness.env.DB = originalDb;
  await harness.env.DB.batch([
    harness.env.DB.prepare('DELETE FROM managed_deliveries'),
    harness.env.DB.prepare('DELETE FROM audit_log'),
    harness.env.DB.prepare('DELETE FROM idempotency_keys'),
    harness.env.DB.prepare('DELETE FROM render_snapshots'),
    harness.env.DB.prepare('DELETE FROM diagrams'),
    harness.env.DB.prepare('DELETE FROM teams'),
    harness.env.DB.prepare('DELETE FROM team_members'),
    harness.env.DB.prepare('DELETE FROM account_daily_usage'),
  ]);
});

async function status(promise: Promise<unknown>): Promise<number | 'ok'> {
  try { await promise; return 'ok'; } catch (error) { return (error as { status: number }).status; }
}

async function makeCapture(space = 'u:alice', creator = alice) {
  const model = await createDiagram(harness.env, creator, space, 'model.dg', 'model\nservice api "Old"');
  const view = await createDiagram(harness.env, creator, space, 'view.dg', 'architecture\nuse ./model.dg\nshow api');
  const viewRow = await access(harness.env, creator, view.id, 'read');
  const pin = await captureSnapshot(harness.env, creator, view.id, 'light');
  return { model, view, viewRow, pin, revision: sourceRevision(viewRow) };
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

it('normal revoke increments generation exactly once and same-key repeat does not increment again', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  const r1 = await revokeManagedDelivery(env, alice, d.id, { expectedGeneration: d.generation, idempotencyKey: 'revgen' });
  expect(r1.lifecycle).toBe('revoked');
  expect(r1.generation).toBe(d.generation + 1);
  const revokeAudits = await env.DB.prepare("SELECT context_json FROM audit_log WHERE operation='delivery-revoke'").all<{ context_json: string }>();
  expect(revokeAudits.results).toHaveLength(1);
  expect(JSON.parse(revokeAudits.results[0]!.context_json).generation).toBe(d.generation + 1);
  const r2 = await revokeManagedDelivery(env, alice, d.id, { expectedGeneration: d.generation, idempotencyKey: 'revgen' });
  expect(r2.lifecycle).toBe('revoked');
  expect(r2.generation).toBe(d.generation + 1);
  const afterAudit = await env.DB.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE operation='delivery-revoke'").first<{ c: number }>();
  expect(afterAudit!.c).toBe(1);
});

it('default and requested limit 100 both clamp to max 5 with stable cursor', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  for (let i = 0; i < 7; i++) {
    await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: `L${i}`, expectedRevision: revision });
  }
  const defaultPage = await listManagedDeliveries(env, alice, view.id);
  expect(defaultPage.items).toHaveLength(5);
  const requested = await listManagedDeliveries(env, alice, view.id, { limit: 100 });
  expect(requested.items).toHaveLength(5);
  expect(requested.nextCursor).toBe(defaultPage.nextCursor);
  const nextDefault = await listManagedDeliveries(env, alice, view.id, { cursor: defaultPage.nextCursor, limit: 5 });
  const nextRequested = await listManagedDeliveries(env, alice, view.id, { cursor: requested.nextCursor, limit: 5 });
  expect(nextDefault.items.map((item) => item.id)).toEqual(nextRequested.items.map((item) => item.id));
  expect(nextDefault.items).toHaveLength(2);
});

it('missing captured identity is unknown, not stale', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  await env.DB.prepare('UPDATE render_snapshots SET dependency_manifest = NULL WHERE id = ?').bind(pin.id).run();
  const got = await getManagedDelivery(env, alice, delivery.id);
  expect(got.deliveryState).toBe('unknown');
  expect(await status(readManagedDeliveryArtifact(env, alice, delivery.id))).toBe(404);
});

it('deleted dependency metadata is unknown, not stale', async () => {
  const { env } = harness;
  const { view, pin, revision, model } = await makeCapture();
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  await env.DB.prepare('DELETE FROM diagrams WHERE id = ?').bind(model.id).run();
  const got = await getManagedDelivery(env, alice, delivery.id);
  expect(got.deliveryState).toBe('unknown');
  expect(await status(readManagedDeliveryArtifact(env, alice, delivery.id))).toBe(404);
});

it('creator downgrade to viewer gives permission-denied metadata while root owner can still get metadata; bytes remain blocked', async () => {
  const { env } = harness;
  const team = await createTeam(env, alice, 'Team');
  const space = teamSpace(team.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(team.id, carol.id).run();
  const { view, pin, revision } = await makeCapture(space, carol);
  const delivery = await createManagedDelivery(env, carol, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  await env.DB.prepare("UPDATE team_members SET role = 'viewer' WHERE team_id = ? AND user_id = ?").bind(team.id, carol.id).run();
  const carolMeta = await getManagedDelivery(env, carol, delivery.id);
  expect(carolMeta.deliveryState).toBe('permission-denied');
  const aliceMeta = await getManagedDelivery(env, alice, delivery.id);
  expect(aliceMeta.id).toBe(delivery.id);
  expect(await status(readManagedDeliveryArtifact(env, carol, delivery.id))).toBe(403);
  expect(await status(readManagedDeliveryArtifact(env, alice, delivery.id))).toBe(403);
});

it('authorized create and revoke accept deferred body thunk', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const createThunk = vi.fn(async () => ({ snapshotId: pin.id, label: 'Home', expectedRevision: revision }));
  const delivery = await createManagedDelivery(env, alice, view.id, createThunk);
  expect(createThunk).toHaveBeenCalled();
  expect(delivery.id).toBeDefined();
  const revokeThunk = vi.fn(async () => ({ expectedGeneration: delivery.generation }));
  const revoked = await revokeManagedDelivery(env, alice, delivery.id, revokeThunk);
  expect(revokeThunk).toHaveBeenCalled();
  expect(revoked.lifecycle).toBe('revoked');
});

it('forbidden actor never invokes deferred body thunk', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const createThunk = vi.fn(async () => ({ snapshotId: pin.id, label: 'Home', expectedRevision: revision }));
  await expect(createManagedDelivery(env, bob, view.id, createThunk)).rejects.toThrow();
  expect(createThunk).not.toHaveBeenCalled();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  const revokeThunk = vi.fn(async () => ({ expectedGeneration: d.generation }));
  await expect(revokeManagedDelivery(env, bob, d.id, revokeThunk)).rejects.toThrow();
  expect(revokeThunk).not.toHaveBeenCalled();
});

it('real CAS race at final batch mutates source_key before original batch and rolls back', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const originalDb = env.DB;
  const origBatch = env.DB.batch.bind(env.DB);
  const origPrepare = env.DB.prepare.bind(env.DB);
  env.DB = new Proxy(originalDb, {
    get(target, prop, receiver) {
      if (prop === 'batch') return async (stmts: any) => {
        await origPrepare("UPDATE diagrams SET source_key = ? WHERE id = ?").bind('changed', view.id).run();
        return origBatch(stmts);
      };
      if (prop === 'prepare') return origPrepare;
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  const beforeAudit = await originalDb.prepare('SELECT COUNT(*) AS c FROM audit_log').first<{ c: number }>();
  const beforeReceipts = await originalDb.prepare('SELECT COUNT(*) AS c FROM idempotency_keys').first<{ c: number }>();
  const beforeRows = await originalDb.prepare('SELECT COUNT(*) AS c FROM managed_deliveries').first<{ c: number }>();
  let artifactKey = '';
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET.put = async (key: string, value: any, opts: any) => { artifactKey = key; return origPut(key, value, opts); };
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'casrace' }))).toBe(409);
  env.DB = originalDb as any;
  env.BUCKET.put = origPut;
  const afterAudit = await env.DB.prepare('SELECT COUNT(*) AS c FROM audit_log').first<{ c: number }>();
  const afterReceipts = await env.DB.prepare('SELECT COUNT(*) AS c FROM idempotency_keys').first<{ c: number }>();
  const afterRows = await env.DB.prepare('SELECT COUNT(*) AS c FROM managed_deliveries').first<{ c: number }>();
  expect(afterAudit!.c).toBe(beforeAudit!.c);
  expect(afterReceipts!.c).toBe(beforeReceipts!.c);
  expect(afterRows!.c).toBe(beforeRows!.c);
  const row = await env.DB.prepare('SELECT source_key FROM diagrams WHERE id = ?').bind(view.id).first<{ source_key: string }>();
  expect(row!.source_key).toBe('changed');
  if (artifactKey) expect(await env.BUCKET.get(artifactKey)).toBeNull();
});

it('real revoke CAS race changes generation before batch and preserves concurrent update without audit or receipt', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'revrace' });
  const originalDb = env.DB;
  const origBatch = env.DB.batch.bind(env.DB);
  const origPrepare = env.DB.prepare.bind(env.DB);
  env.DB = new Proxy(originalDb, {
    get(target, prop, receiver) {
      if (prop === 'batch') return async (stmts: any) => {
        await origPrepare("UPDATE managed_deliveries SET generation = ? WHERE id = ?").bind(d.generation + 7, d.id).run();
        return origBatch(stmts);
      };
      if (prop === 'prepare') return origPrepare;
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  const beforeAudit = await originalDb.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE operation='delivery-revoke'").first<{ c: number }>();
  const beforeReceipts = await originalDb.prepare('SELECT COUNT(*) AS c FROM idempotency_keys').first<{ c: number }>();
  expect(await status(revokeManagedDelivery(env, alice, d.id, { expectedGeneration: d.generation, idempotencyKey: 'revrace' }))).toBe(409);
  env.DB = originalDb as any;
  const afterAudit = await env.DB.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE operation='delivery-revoke'").first<{ c: number }>();
  const afterReceipts = await env.DB.prepare('SELECT COUNT(*) AS c FROM idempotency_keys').first<{ c: number }>();
  expect(afterAudit!.c).toBe(beforeAudit!.c);
  expect(afterReceipts!.c).toBe(beforeReceipts!.c);
  const row = await env.DB.prepare('SELECT lifecycle, generation FROM managed_deliveries WHERE id = ?').bind(d.id).first<{ lifecycle: string; generation: number }>();
  expect(row!.lifecycle).toBe('active');
  expect(row!.generation).toBe(d.generation + 7);
});

it('tampered capture SVG with genuine embedded source is 409 before managed artifact copy', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const record = await env.DB.prepare('SELECT storage_key FROM render_snapshots WHERE id = ? AND diagram_id = ?').bind(pin.id, view.id).first<{ storage_key: string }>();
  const obj = await env.BUCKET.get(record!.storage_key);
  const data = await obj.json<{ entry: string; files: Record<string, string>; svg: string; theme: string }>();
  const payload = encodeSource({ entry: data.entry, files: data.files });
  const tamperedSvg = `<svg width="100" height="80"><metadata id="dg-source">${escapeXml(payload)}</metadata></svg>`;
  expect(readSvgSource(tamperedSvg)).toBeDefined();
  await env.BUCKET.put(record!.storage_key, JSON.stringify({ ...data, svg: tamperedSvg }), { httpMetadata: { contentType: 'application/json' } });

  let puts = 0;
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET = new Proxy(env.BUCKET, {
    get(target, prop, receiver) {
      if (prop === 'put') return (...args: any[]) => { puts++; return origPut(...args); };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).toBe(409);
  env.BUCKET = baseBucket;
  expect(puts).toBe(0);
});

it('snapshot R2 object over 8 MiB returns 413 before any text json or body read', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const origGet = env.BUCKET.get.bind(env.BUCKET);
  let textCalls = 0;
  let jsonCalls = 0;
  let bodyRead = false;
  env.BUCKET = new Proxy(env.BUCKET, {
    get(target, prop, receiver) {
      if (prop === 'get') return async (key: any) => {
        return {
          size: 8 * 1024 * 1024 + 1,
          text: async () => { textCalls++; return '{}'; },
          json: async () => { jsonCalls++; return {}; },
          body: { getReader() { bodyRead = true; return { read: async () => ({ done: true, value: undefined }) }; } },
        } as any;
      };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  const res = await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }));
  expect(res).toBe(413);
  env.BUCKET = baseBucket;
  expect(textCalls).toBe(0);
  expect(jsonCalls).toBe(0);
  expect(bodyRead).toBe(false);
});

it('private create receipt is exactly deliveryId and request_hash preserves original C1 formula', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: '  Home  ', expectedRevision: revision, expiresInDays: 3, idempotencyKey: 'receiptkey' });
  const row = await env.DB.prepare('SELECT result_json, request_hash FROM idempotency_keys WHERE actor = ? AND key = ? AND operation = ?').bind(alice.id, 'receiptkey', 'delivery-create').first<{ result_json: string; request_hash: string }>();
  expect(row).not.toBeNull();
  const parsed = JSON.parse(row!.result_json);
  expect(Object.keys(parsed).sort()).toEqual(['deliveryId']);
  expect(parsed.deliveryId).toBe(delivery.id);
  const expectedHash = await sha256(JSON.stringify([view.id, pin.id, 'Home', 'private', revision, 3]));
  expect(row!.request_hash).toBe(expectedHash);
});
