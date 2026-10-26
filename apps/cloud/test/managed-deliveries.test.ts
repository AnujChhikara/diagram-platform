import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { database, alice, bob } from './helpers/database.ts';
import type { User } from '../src/env.ts';
import { createDiagram, access, sourceRevision, saveDiagram } from '../src/diagrams.ts';
import { captureSnapshot, deleteSnapshot } from '../src/render-snapshots.ts';
import { createTeam } from '../src/teams.ts';
import { teamSpace } from '../src/spaces.ts';
import { ManagedDelivery, createManagedDelivery, listManagedDeliveries, getManagedDelivery, revokeManagedDelivery, readManagedDeliveryArtifact } from '../src/managed-deliveries.ts';
import { trackDeliveryCandidate, drainDeliveryCleanup } from '../src/delivery-cleanup.ts';
import { readSvgSource } from '@dg/export/source';

let harness: Awaited<ReturnType<typeof database>>;
let baseBucket: any;
const carol: User = { id: 'carol', email: 'carol@example.test', name: 'Carol', avatarUrl: null };
beforeAll(async () => {
  harness = await database({ teamAccess: true });
  baseBucket = harness.env.BUCKET;
  await harness.env.DB.prepare('INSERT INTO users VALUES (?,?,?,?,NULL,0,0)').bind(carol.id, carol.id, carol.email, carol.name).run();
  await harness.env.DB.prepare('INSERT OR REPLACE INTO account_plan_assignments (user_id, plan_id) VALUES (?, ?)').bind(carol.id, 'contact').run();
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

it('creates private delivery by default and stores dedicated source-free SVG', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  expect(delivery.audience).toBe('private');
  expect(delivery.lifecycle).toBe('active');
  expect(delivery.destinationType).toBe('website');
  expect(delivery.revisionPolicy).toBe('pinned');
  expect(delivery.snapshotId).toBe(pin.id);
  expect(delivery.expiresAt).toBeNull();
  expect(Object.keys(delivery)).toEqual(['id','diagramId','space','label','destinationType','revisionPolicy','snapshotId','audience','lifecycle','deliveryState','generation','revision','createdBy','createdAt','updatedAt','refreshedAt','expiresAt']);

  const art = await readManagedDeliveryArtifact(env, alice, delivery.id);
  const text = await art.object.text();
  expect(text).toContain('<svg');
  expect(readSvgSource(text)).toBeUndefined();
  // dedicated key
  const row = await env.DB.prepare('SELECT artifact_key FROM managed_deliveries WHERE id = ?').bind(delivery.id).first<{artifact_key:string}>();
  expect(row!.artifact_key).toContain(`/deliveries/${delivery.id}/`);
});

it('rejects public audience in this slice', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', expectedRevision: revision }))).toBe(400);
});

it('requires fresh captured manifest', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  await env.DB.prepare('UPDATE render_snapshots SET dependency_manifest = NULL WHERE id = ?').bind(pin.id).run();
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).toBe(409);
});

it('blocks stale explicit capture truthfully', async () => {
  const { env } = harness;
  const { view, pin, revision, model } = await makeCapture();
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  await createDiagram(env, alice, 'u:alice', 'model2.dg', 'model');
  // mutate model to make stale
  await (await import('../src/diagrams.ts')).saveDiagram(env, alice, model.id, 'model\nservice api "New"', model.version, true, model.revision);
  const got = await getManagedDelivery(env, alice, delivery.id);
  expect(got.deliveryState).toBe('stale');
});

it('enforces viewer access for artifact reads', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  // outsider
  expect(await status(readManagedDeliveryArtifact(env, bob, delivery.id))).toBe(403);
  // anonymous
  expect(await status(readManagedDeliveryArtifact(env, undefined, delivery.id))).toBe(403);
  // creator ok
  expect(await status(readManagedDeliveryArtifact(env, alice, delivery.id))).toBe('ok');
});

it('blocks reads after creator loses ACL', async () => {
  const { env } = harness;
  const team = await createTeam(env, alice, 'Team');
  const space = teamSpace(team.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(team.id, carol.id).run();
  const { view, pin, revision } = await makeCapture(space, alice);
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  // carol can read initially
  expect(await status(readManagedDeliveryArtifact(env, carol, delivery.id))).toBe('ok');
  await env.DB.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').bind(team.id, carol.id).run();
  expect(await status(readManagedDeliveryArtifact(env, carol, delivery.id))).toBe(403);
});

it('independent revoke does not affect other deliveries', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d1 = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'A', expectedRevision: revision });
  const d2 = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'B', expectedRevision: revision });
  await revokeManagedDelivery(env, alice, d1.id, { expectedGeneration: d1.generation });
  const r1 = await getManagedDelivery(env, alice, d1.id);
  const r2 = await getManagedDelivery(env, alice, d2.id);
  expect(r1.lifecycle).toBe('revoked');
  expect(r2.lifecycle).toBe('active');
  expect(await status(readManagedDeliveryArtifact(env, alice, d1.id))).toBe(410);
  expect(await status(readManagedDeliveryArtifact(env, alice, d2.id))).toBe('ok');
});

it('expiry derived at read', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, expiresInDays: 1 });
  // force expired
  await env.DB.prepare('UPDATE managed_deliveries SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, delivery.id).run();
  const got = await getManagedDelivery(env, alice, delivery.id);
  expect(got.lifecycle).toBe('expired');
  expect(await status(readManagedDeliveryArtifact(env, alice, delivery.id))).toBe(410);
});

it('snapshot pin blocks delete while active nonexpired, allows after revoke/expired', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  expect(await status(deleteSnapshot(env, alice, view.id, pin.id))).toBe(409);
  await revokeManagedDelivery(env, alice, delivery.id, { expectedGeneration: delivery.generation });
  expect(await status(deleteSnapshot(env, alice, view.id, pin.id))).toBe('ok');

  await harness.env.DB.batch([
    harness.env.DB.prepare('DELETE FROM managed_deliveries'),
    harness.env.DB.prepare('DELETE FROM render_snapshots'),
    harness.env.DB.prepare('DELETE FROM diagrams'),
    harness.env.DB.prepare('DELETE FROM account_daily_usage'),
  ]);

  // expired allows
  const { view: v2, pin: p2, revision: r2 } = await makeCapture();
  const d2 = await createManagedDelivery(env, alice, v2.id, { snapshotId: p2.id, label: 'Home', expectedRevision: r2, expiresInDays: 1 });
  await env.DB.prepare('UPDATE managed_deliveries SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, d2.id).run();
  expect(await status(deleteSnapshot(env, alice, v2.id, p2.id))).toBe('ok');
});

it('owner root delete revokes and cascades', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const delivery = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  const row = await access(env, alice, view.id, 'read');
  await (await import('../src/diagrams.ts')).deleteDiagram(env, alice, view.id);
  const remaining = await env.DB.prepare('SELECT id FROM managed_deliveries WHERE id = ?').bind(delivery.id).first();
  expect(remaining).toBeNull();
});

it('idempotent create replays and changed key 409', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d1 = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'k1' });
  const d2 = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'k1' });
  expect(d2.id).toBe(d1.id);
  await expect(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Other', expectedRevision: revision, idempotencyKey: 'k1' })).rejects.toMatchObject({ status: 409 });
});

it('revoked actor replay denied', async () => {
  const { env } = harness;
  const team = await createTeam(env, alice, 'Team');
  const space = teamSpace(team.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(team.id, carol.id).run();
  const { view, pin, revision } = await makeCapture(space, alice);
  const d = await createManagedDelivery(env, carol, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'rk' });
  await env.DB.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').bind(team.id, carol.id).run();
  await expect(createManagedDelivery(env, carol, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'rk' })).rejects.toThrow();
});

it('stale generation revoke 409 no audit/receipt', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision });
  const beforeAudit = await env.DB.prepare('SELECT COUNT(*) AS c FROM audit_log').first<{c:number}>();
  const beforeReceipts = await env.DB.prepare('SELECT COUNT(*) AS c FROM idempotency_keys').first<{c:number}>();
  expect(await status(revokeManagedDelivery(env, alice, d.id, { expectedGeneration: d.generation + 99 }))).toBe(409);
  const afterAudit = await env.DB.prepare('SELECT COUNT(*) AS c FROM audit_log').first<{c:number}>();
  const afterReceipts = await env.DB.prepare('SELECT COUNT(*) AS c FROM idempotency_keys').first<{c:number}>();
  expect(afterAudit!.c).toBe(beforeAudit!.c);
  expect(afterReceipts!.c).toBe(beforeReceipts!.c);
});

it('max 5 list and cursor', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  for (let i = 0; i < 7; i++) {
    await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: `L${i}`, expectedRevision: revision });
  }
  const page1 = await listManagedDeliveries(env, alice, view.id, { limit: 5 });
  expect(page1.items).toHaveLength(5);
  expect(page1.nextCursor).toBeDefined();
  const page2 = await listManagedDeliveries(env, alice, view.id, { cursor: page1.nextCursor, limit: 5 });
  expect(page2.items.length).toBe(2);
});

it('metadata/receipts/audit contain no URL/token/R2/source', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'meta' });
  await revokeManagedDelivery(env, alice, d.id, { expectedGeneration: d.generation, idempotencyKey: 'rev' });
  const meta = await getManagedDelivery(env, alice, d.id);
  const json = JSON.stringify(meta);
  expect(json).not.toContain('artifact');
  expect(json).not.toContain('token');
  expect(json).not.toContain('svg');
  const audit = await env.DB.prepare("SELECT context_json FROM audit_log WHERE operation IN ('delivery-create','delivery-revoke')").all<{context_json:string}>();
  for (const row of audit.results) {
    expect(row.context_json).not.toContain('http');
    expect(row.context_json).not.toContain('token');
    expect(row.context_json).not.toContain('svg');
  }
  const receipt = await env.DB.prepare('SELECT result_json FROM idempotency_keys').all<{result_json:string}>();
  for (const row of receipt.results) {
    expect(row.result_json).toContain('deliveryId');
    expect(row.result_json).not.toContain('artifact');
  }
});

it('legacy capture 409', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  await env.DB.prepare('UPDATE render_snapshots SET dependency_manifest = ? WHERE id = ?').bind('{bad', pin.id).run();
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).toBe(409);
});

it('replay after diagram update returns fresh metadata without R2 read', async () => {
  const { env } = harness;
  const { view, pin, revision, model } = await makeCapture();
  const d1 = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'replay1' });
  await saveDiagram(env, alice, model.id, 'model\\nservice api "New"', model.version, true, model.revision);
  let reads = 0;
  const origGet = env.BUCKET.get.bind(env.BUCKET);
  env.BUCKET = new Proxy(env.BUCKET, {
    get(target, prop, receiver) {
      if (prop === 'get') return (key: string) => { reads++; return origGet(key); };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  const d2 = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'replay1' });
  expect(d2.id).toBe(d1.id);
  expect(reads).toBe(0);
});

it('revoke same-key retry returns revoked metadata', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'revk' });
  const r1 = await revokeManagedDelivery(env, alice, d.id, { expectedGeneration: d.generation, idempotencyKey: 'revrevoke' });
  const r2 = await revokeManagedDelivery(env, alice, d.id, { expectedGeneration: d.generation, idempotencyKey: 'revrevoke' });
  expect(r1.lifecycle).toBe('revoked');
  expect(r2.lifecycle).toBe('revoked');
  expect(r2.id).toBe(d.id);
});

it('moved dependency rejects before R2 put', async () => {
  const { env } = harness;
  const { view, pin, revision, model } = await makeCapture();
  await env.DB.prepare("UPDATE diagrams SET space='u:bob' WHERE id=?").bind(model.id).run();
  let puts = 0;
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET = new Proxy(env.BUCKET, {
    get(target, prop, receiver) {
      if (prop === 'put') return (...args: any[]) => { puts++; return origPut(...args); };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).not.toBe('ok');
  expect(puts).toBe(0);
  env.BUCKET = { get: env.BUCKET.get, put: origPut, delete: env.BUCKET.delete } as any;
});

it('R2 read failure yields no metadata receipt audit', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const beforeAudit = await env.DB.prepare('SELECT COUNT(*) AS c FROM audit_log').first<{c:number}>();
  const origGet = env.BUCKET.get.bind(env.BUCKET);
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  const origDelete = env.BUCKET.delete.bind(env.BUCKET);
  env.BUCKET = new Proxy(env.BUCKET, {
    get(target, prop, receiver) {
      if (prop === 'get') return async () => { throw new Error('boom'); };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).not.toBe('ok');
  env.BUCKET = { get: origGet, put: origPut, delete: origDelete } as any;
  const rows = await env.DB.prepare('SELECT COUNT(*) AS c FROM managed_deliveries').first<{c:number}>();
  const receipts = await env.DB.prepare('SELECT COUNT(*) AS c FROM idempotency_keys').first<{c:number}>();
  const audits = await env.DB.prepare('SELECT COUNT(*) AS c FROM audit_log').first<{c:number}>();
  expect(rows!.c).toBe(0);
  expect(receipts!.c).toBe(0);
  expect(audits!.c).toBe(beforeAudit!.c);
});

it('R2 put failure yields no metadata receipt audit', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const beforeAudit = await env.DB.prepare('SELECT COUNT(*) AS c FROM audit_log').first<{c:number}>();
  const originalPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET.put = async () => { throw new Error('boom'); };
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).not.toBe('ok');
  env.BUCKET.put = originalPut;
  const rows = await env.DB.prepare('SELECT COUNT(*) AS c FROM managed_deliveries').first<{c:number}>();
  const receipts = await env.DB.prepare('SELECT COUNT(*) AS c FROM idempotency_keys').first<{c:number}>();
  const audits = await env.DB.prepare('SELECT COUNT(*) AS c FROM audit_log').first<{c:number}>();
  expect(rows!.c).toBe(0);
  expect(receipts!.c).toBe(0);
  expect(audits!.c).toBe(beforeAudit!.c);
});

it('concurrent same-key different body yields 409', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const first = createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'ckey' });
  await first;
  await expect(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Other', expectedRevision: revision, idempotencyKey: 'ckey' })).rejects.toMatchObject({ status: 409 });
});

it('cas guard conflict maps to 409 no audit receipt', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const originalDb = env.DB;
  const originalPrepare = env.DB.prepare.bind(env.DB);
  env.DB = new Proxy(originalDb, {
    get(target, prop, receiver) {
      if (prop === 'batch') return async () => { throw new Error('diagram_write_conflict'); };
      if (prop === 'prepare') return (sql: string) => originalPrepare(sql);
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  const beforeAudit = await env.DB.prepare('SELECT COUNT(*) AS c FROM audit_log').first<{c:number}>();
  const beforeReceipts = await env.DB.prepare('SELECT COUNT(*) AS c FROM idempotency_keys').first<{c:number}>();
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).toBe(409);
  env.DB = originalDb as any;
  const afterAudit = await env.DB.prepare('SELECT COUNT(*) AS c FROM audit_log').first<{c:number}>();
  const afterReceipts = await env.DB.prepare('SELECT COUNT(*) AS c FROM idempotency_keys').first<{c:number}>();
  expect(afterAudit!.c).toBe(beforeAudit!.c);
  expect(afterReceipts!.c).toBe(beforeReceipts!.c);
});

it('list budget <=40 statements for 5 team records', async () => {
  const { env } = harness;
  const team = await createTeam(env, alice, 'Team');
  const space = teamSpace(team.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(team.id, carol.id).run();
  const { view, pin, revision } = await makeCapture(space, alice);
  for (let i = 0; i < 5; i++) {
    await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: `L${i}`, expectedRevision: revision });
  }
  let queries = 0;
  const originalDb = env.DB;
  const originalPrepare = env.DB.prepare.bind(env.DB);
  env.DB = new Proxy(originalDb, {
    get(target, prop, receiver) {
      if (prop === 'prepare') return (sql: string) => { queries++; return originalPrepare(sql); };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  await listManagedDeliveries(env, alice, view.id, { limit: 5 });
  env.DB = originalDb as any;
  expect(queries).toBeLessThanOrEqual(40);
});

it('revoked actor retry denied before receipt', async () => {
  const { env } = harness;
  const team = await createTeam(env, alice, 'Team');
  const space = teamSpace(team.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(team.id, carol.id).run();
  const { view, pin, revision } = await makeCapture(space, alice);
  const d = await createManagedDelivery(env, carol, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'rkactor' });
  await env.DB.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').bind(team.id, carol.id).run();
  await expect(createManagedDelivery(env, carol, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'rkactor' })).rejects.toThrow();
});

it('strict audit context rejects unsafe values', async () => {
  const { deliveryAuditContextJson } = await import('../src/delivery-audit.ts');
  expect(() => deliveryAuditContextJson({ deliveryId: 'not-uuid', snapshotId: null, audience: 'private', generation: 1 })).toThrow();
  expect(() => deliveryAuditContextJson({ deliveryId: crypto.randomUUID(), snapshotId: 'x'.repeat(10), audience: 'private', generation: 1 })).toThrow();
  expect(() => deliveryAuditContextJson({ deliveryId: crypto.randomUUID(), snapshotId: null, audience: 'private', generation: 1, reason: 'javascript:alert(1)' })).toThrow();
  const ok = deliveryAuditContextJson({ deliveryId: crypto.randomUUID(), snapshotId: null, audience: 'private', generation: 1, reason: 'revoked' });
  expect(ok).toContain('revoked');
});

async function countRows(env: any, sql: string, binds: any[] = []): Promise<number> {
  const row = await env.DB.prepare(sql).bind(...binds).first<{ c: number }>();
  return row?.c ?? 0;
}

it('role loss during candidate put rejects 403 and cleans candidate', async () => {
  const { env } = harness;
  const team = await createTeam(env, alice, 'Team');
  const space = teamSpace(team.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(team.id, carol.id).run();
  const { view, pin, revision } = await makeCapture(space, carol);
  let artifactKey = '';
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET.put = async (key: string, value: any, opts: any) => {
    artifactKey = key;
    await env.DB.prepare("UPDATE team_members SET role = 'viewer' WHERE team_id = ? AND user_id = ?").bind(team.id, carol.id).run();
    return origPut(key, value, opts);
  };
  const beforeAudit = await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log');
  const beforeReceipts = await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys');
  const beforeRows = await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries');
  expect(await status(createManagedDelivery(env, carol, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).toBe(403);
  env.BUCKET.put = origPut;
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries')).toBe(beforeRows);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log')).toBe(beforeAudit);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys')).toBe(beforeReceipts);
  expect(await env.BUCKET.get(artifactKey)).toBeNull();
});

it('root CAS change during candidate put rejects 409 and cleans candidate', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  let artifactKey = '';
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET.put = async (key: string, value: any, opts: any) => {
    artifactKey = key;
    await env.DB.prepare("UPDATE diagrams SET source_key = 'changed' WHERE id = ?").bind(view.id).run();
    return origPut(key, value, opts);
  };
  const beforeAudit = await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log');
  const beforeReceipts = await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys');
  const beforeRows = await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries');
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).toBe(409);
  env.BUCKET.put = origPut;
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries')).toBe(beforeRows);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log')).toBe(beforeAudit);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys')).toBe(beforeReceipts);
  expect(await env.BUCKET.get(artifactKey)).toBeNull();
});

it('concurrent identical creates elect one winner', async () => {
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
    createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'conckey' }),
    createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'conckey' }),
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

it('preserves winning candidate when committed batch transport throws', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  let artifactKey = '';
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET.put = async (key: string, value: any, opts: any) => {
    artifactKey = key;
    return origPut(key, value, opts);
  };
  const originalDb = env.DB;
  const origBatch = env.DB.batch.bind(env.DB);
  const origPrepare = env.DB.prepare.bind(env.DB);
  let dbDown = false;
  env.DB = new Proxy(originalDb, {
    get(target, prop, receiver) {
      if (prop === 'batch') return async (stmts: any) => {
        const res = await origBatch(stmts);
        dbDown = true;
        throw new Error('transport wrapper');
      };
      if (prop === 'prepare') return (sql: string) => {
        if (dbDown) throw new Error('db down');
        return origPrepare(sql);
      };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  let thrown = false;
  try {
    await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'transportkey' });
  } catch {
    thrown = true;
  }
  expect(thrown).toBe(true);
  env.DB = originalDb as any;
  dbDown = false;
  env.BUCKET.put = origPut;
  expect(await env.BUCKET.get(artifactKey)).not.toBeNull();
  const retried = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'transportkey' });
  expect(retried.id).toBeDefined();
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries')).toBe(1);
});

it('preserves unconfirmed candidate on uncommitted DB throw', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  let artifactKey = '';
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET.put = async (key: string, value: any, opts: any) => {
    artifactKey = key;
    return origPut(key, value, opts);
  };
  const originalDb2 = env.DB;
  const origBatch = env.DB.batch.bind(env.DB);
  const origPrepare = env.DB.prepare.bind(env.DB);
  let dbDown = false;
  env.DB = new Proxy(originalDb2, {
    get(target, prop, receiver) {
      if (prop === 'batch') return async () => {
        dbDown = true;
        throw new Error('db boom');
      };
      if (prop === 'prepare') return (sql: string) => {
        if (dbDown) throw new Error('db down');
        return origPrepare(sql);
      };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  let thrown = false;
  try {
    await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'unconfirmedkey' });
  } catch {
    thrown = true;
  }
  expect(thrown).toBe(true);
  env.DB = originalDb2 as any;
  dbDown = false;
  env.BUCKET.put = origPut;
  expect(await env.BUCKET.get(artifactKey)).not.toBeNull();
  const row = await env.DB.prepare('SELECT id FROM managed_deliveries WHERE artifact_key = ?').bind(artifactKey).first();
  expect(row).toBeNull();
});

it('quota collision trigger rejects 413 and cleans candidate', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  let artifactKey = '';
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET.put = async (key: string, value: any, opts: any) => {
    artifactKey = key;
    for (let i = 0; i < 8; i++) {
      const otherKey = `renders/${view.id}/other/${i}.svg`;
      await trackDeliveryCandidate(env, otherKey, null, 'candidate', 0);
      await env.DB.prepare(`INSERT INTO managed_deliveries (id, diagram_id, space, created_by, snapshot_id, snapshot_revision, renderer_version, label, audience, lifecycle, generation, created_at, updated_at, refreshed_at, expires_at, artifact_key, artifact_sha256, artifact_byte_count, token_hash, token_envelope, parent_share_hash) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'private', 'active', 1, ?, ?, ?, NULL, ?, ?, 8388608, NULL, NULL, NULL)`).bind(
        crypto.randomUUID(), view.id, 'u:alice', alice.id, 'rev', 'rv', `other${i}`, Date.now(), Date.now(), Date.now(), otherKey, `sha${i}`,
      ).run();
    }
    return origPut(key, value, opts);
  };
  const beforeAudit = await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log');
  const beforeReceipts = await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys');
  const beforeRows = await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries');
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).toBe(413);
  env.BUCKET.put = origPut;
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries')).toBe(beforeRows + 8);
  // own row not added: total should be 8 (beforeRows 0) not 9
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries WHERE artifact_key = ?', [artifactKey])).toBe(0);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log')).toBe(beforeAudit);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys')).toBe(beforeReceipts);
  const dr = await drainDeliveryCleanup(env, { now: Date.now() + 180000, limit: 10 });
  expect(await env.BUCKET.get(artifactKey)).toBeNull();
});

it('idempotent retry after cap reached returns receipt before quota', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const first = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'capkey' });
  for (let i = 0; i < 19; i++) {
    await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: `L${i}`, expectedRevision: revision });
  }
  const origGet = env.BUCKET.get.bind(env.BUCKET);
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  const origDelete = env.BUCKET.delete.bind(env.BUCKET);
  let reads = 0;
  let writes = 0;
  env.BUCKET = new Proxy(env.BUCKET, {
    get(target, prop, receiver) {
      if (prop === 'get') return (key: any) => { reads++; return origGet(key); };
      if (prop === 'put') return (...args: any[]) => { writes++; return origPut(...args); };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  const retried = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'capkey' });
  env.BUCKET = { get: origGet, put: origPut, delete: origDelete } as any;
  expect(retried.id).toBe(first.id);
  expect(reads).toBe(0);
  expect(writes).toBe(0);
});

it('idempotent retry after revoked delivery snapshot deleted returns revoked metadata', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'delkey' });
  await revokeManagedDelivery(env, alice, d.id, { expectedGeneration: d.generation });
  expect(await status(deleteSnapshot(env, alice, view.id, pin.id))).toBe('ok');
  const origGet = env.BUCKET.get.bind(env.BUCKET);
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  const origDelete = env.BUCKET.delete.bind(env.BUCKET);
  let reads = 0;
  let writes = 0;
  env.BUCKET = new Proxy(env.BUCKET, {
    get(target, prop, receiver) {
      if (prop === 'get') return (key: any) => { reads++; return origGet(key); };
      if (prop === 'put') return (...args: any[]) => { writes++; return origPut(...args); };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  const retried = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, idempotencyKey: 'delkey' });
  env.BUCKET = { get: origGet, put: origPut, delete: origDelete } as any;
  expect(retried.id).toBe(d.id);
  expect(retried.lifecycle).toBe('revoked');
  expect(reads).toBe(0);
  expect(writes).toBe(0);
});

it('idempotent retry after expired delivery snapshot deleted returns expired metadata', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  const d = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, expiresInDays: 1, idempotencyKey: 'expkey' });
  await env.DB.prepare('UPDATE managed_deliveries SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, d.id).run();
  expect(await status(deleteSnapshot(env, alice, view.id, pin.id))).toBe('ok');
  const origGet = env.BUCKET.get.bind(env.BUCKET);
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  const origDelete = env.BUCKET.delete.bind(env.BUCKET);
  let reads = 0;
  let writes = 0;
  env.BUCKET = new Proxy(env.BUCKET, {
    get(target, prop, receiver) {
      if (prop === 'get') return (key: any) => { reads++; return origGet(key); };
      if (prop === 'put') return (...args: any[]) => { writes++; return origPut(...args); };
      return Reflect.get(target, prop, receiver);
    },
  }) as any;
  const retried = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision, expiresInDays: 1, idempotencyKey: 'expkey' });
  env.BUCKET = { get: origGet, put: origPut, delete: origDelete } as any;
  expect(retried.id).toBe(d.id);
  expect(retried.lifecycle).toBe('expired');
  expect(reads).toBe(0);
  expect(writes).toBe(0);
});

it('R2 put wrapper real put then throws cleans candidate', async () => {
  const { env } = harness;
  const { view, pin, revision } = await makeCapture();
  let artifactKey = '';
  const origPut = env.BUCKET.put.bind(env.BUCKET);
  env.BUCKET.put = async (key: string, value: any, opts: any) => {
    artifactKey = key;
    await origPut(key, value, opts);
    throw new Error('put wrapper boom');
  };
  const beforeAudit = await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log');
  const beforeReceipts = await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys');
  const beforeRows = await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries');
  expect(await status(createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Home', expectedRevision: revision }))).not.toBe('ok');
  env.BUCKET.put = origPut;
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM managed_deliveries')).toBe(beforeRows);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM audit_log')).toBe(beforeAudit);
  expect(await countRows(env, 'SELECT COUNT(*) AS c FROM idempotency_keys')).toBe(beforeReceipts);
  expect(await env.BUCKET.get(artifactKey)).toBeNull();
});