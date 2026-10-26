import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { database, alice, bob } from './helpers/database.ts';
import type { User } from '../src/env.ts';
import { createDiagram, access, sourceRevision, saveDiagram, setShare } from '../src/diagrams.ts';
import { captureSnapshot, deleteSnapshot } from '../src/render-snapshots.ts';
import { createTeam } from '../src/teams.ts';
import { teamSpace } from '../src/spaces.ts';
import { createManagedDelivery, getManagedDeliveryUrls, readPublicManagedDeliveryArtifact, revokeManagedDelivery, refreshManagedDelivery, reissueManagedDelivery } from '../src/managed-deliveries.ts';
import { readSvgSource } from '@dg/export/source';
import { base64url, sha256, randomToken } from '../src/crypto.ts';
import { readDeliveryKeyring, decryptDeliveryToken } from '../src/delivery-crypto.ts';

let harness: Awaited<ReturnType<typeof database>>;
let baseBucket: any;
let originalDb: any;
const carol: User = { id: 'carol', email: 'carol@example.test', name: 'Carol', avatarUrl: null };
const dummyKey = base64url(new Uint8Array(32).fill(7));

beforeAll(async () => {
  harness = await database({ teamAccess: true });
  baseBucket = harness.env.BUCKET;
  originalDb = harness.env.DB;
  await harness.env.DB.prepare('INSERT INTO users VALUES (?,?,?,?,NULL,0,0)').bind(carol.id, carol.id, carol.email, carol.name).run();
  await harness.env.DB.prepare('INSERT OR REPLACE INTO account_plan_assignments (user_id, plan_id) VALUES (?, ?)').bind(carol.id, 'contact').run();
  harness.env.DELIVERY_TOKEN_KEYS = JSON.stringify({ '1': dummyKey });
  harness.env.DELIVERY_TOKEN_KEY_VERSION = '1';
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

async function createPublic(space = 'u:alice', creator = alice) {
  const { model, view, viewRow, pin, revision } = await makeCapture(space, creator);
  const delivery = await createManagedDelivery(harness.env, creator, view.id, { snapshotId: pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: revision });
  const row = await harness.env.DB.prepare('SELECT token_envelope FROM managed_deliveries WHERE id = ?').bind(delivery.id).first<{ token_envelope: string }>();
  const keyring = await readDeliveryKeyring(harness.env);
  const token = await decryptDeliveryToken(keyring, JSON.parse(row!.token_envelope), { publicationId: delivery.id, diagramId: view.id });
  return { model, view, viewRow, pin, revision, delivery, token };
}

it('canonical invalid token makes zero DB/R2 calls', async () => {
  const { env } = harness;
  let prepares = 0;
  let gets = 0;
  const origPrepare = env.DB.prepare.bind(env.DB);
  const origGet = env.BUCKET.get.bind(env.BUCKET);
  env.DB = new Proxy(env.DB, { get(target, prop, receiver) { if (prop === 'prepare') return (sql: any) => { prepares++; return origPrepare(sql); }; return Reflect.get(target, prop, receiver); } }) as any;
  env.BUCKET = new Proxy(env.BUCKET, { get(target, prop, receiver) { if (prop === 'get') return async (k: any) => { gets++; return origGet(k); }; return Reflect.get(target, prop, receiver); } }) as any;
  expect(await status(readPublicManagedDeliveryArtifact(env, '!' + 'A'.repeat(42)))).toBe(404);
  env.DB = originalDb as any;
  env.BUCKET = baseBucket as any;
  expect(prepares).toBe(0);
  expect(gets).toBe(0);
});

it('encrypted URL recovery requires privilege and returns working token; missing keys 503', async () => {
  const { env } = harness;
  const { delivery, token, view } = await createPublic();
  const urls = await getManagedDeliveryUrls(env, alice, delivery.id);
  expect(urls.viewerUrl).toBe(`${env.APP_URL}/p/${token}`);
  expect(urls.imageUrl).toBe(`${env.APP_URL}/p/${token}.svg`);
  expect(urls.generation).toBe(delivery.generation);
  expect(urls.expiresAt).toBe(delivery.expiresAt);

  // missing keys
  env.DELIVERY_TOKEN_KEYS = undefined as any;
  env.DELIVERY_TOKEN_KEY_VERSION = undefined as any;
  expect(await status(getManagedDeliveryUrls(env, alice, delivery.id))).toBe(503);
  env.DELIVERY_TOKEN_KEYS = JSON.stringify({ '1': dummyKey });
  env.DELIVERY_TOKEN_KEY_VERSION = '1';

});

it('known public read works without encryption keys', async () => {
  const { env } = harness;
  const { delivery, token } = await createPublic();
  env.DELIVERY_TOKEN_KEYS = undefined as any;
  env.DELIVERY_TOKEN_KEY_VERSION = undefined as any;
  const art = await readPublicManagedDeliveryArtifact(env, token);
  const text = await art.object.text();
  expect(text).toContain('<svg');
  expect(readSvgSource(text)).toBeUndefined();
  expect(art.etag).toBe(`"${(await harness.env.DB.prepare('SELECT artifact_sha256 FROM managed_deliveries WHERE id=?').bind(delivery.id).first<{artifact_sha256:string}>())!.artifact_sha256}"`);
  env.DELIVERY_TOKEN_KEYS = JSON.stringify({ '1': dummyKey });
  env.DELIVERY_TOKEN_KEY_VERSION = '1';
});

it('root share off/on cycle blocks old token', async () => {
  const { env } = harness;
  const { token } = await createPublic();
  // turn sharing off then on (new token)
  await setShare(env, alice, (await harness.env.DB.prepare('SELECT diagram_id FROM managed_deliveries WHERE token_hash=?').bind(await sha256(token)).first<{diagram_id:string}>())!.diagram_id, false);
  const diagramId = (await harness.env.DB.prepare('SELECT diagram_id FROM managed_deliveries WHERE token_hash=?').bind(await sha256(token)).first<{diagram_id:string}>())!.diagram_id;
  await setShare(env, alice, diagramId, true);
  expect(await status(readPublicManagedDeliveryArtifact(env, token))).toBe(404);
});

it('original creator ACL demotion blocks read and recovery', async () => {
  const { env } = harness;
  const team = await createTeam(env, alice, 'Team');
  const space = teamSpace(team.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(team.id, carol.id).run();
  const { model, view, pin, revision, delivery, token } = await (async () => {
    const mc = await makeCapture(space, carol);
    const d = await createManagedDelivery(env, carol, mc.view.id, { snapshotId: mc.pin.id, label: 'Home', audience: 'public', acknowledgePublic: true, expectedRevision: mc.revision });
    const r = await env.DB.prepare('SELECT token_envelope FROM managed_deliveries WHERE id = ?').bind(d.id).first<{ token_envelope: string }>();
    const kr = await readDeliveryKeyring(env);
    const t = await decryptDeliveryToken(kr, JSON.parse(r!.token_envelope), { publicationId: d.id, diagramId: mc.view.id });
    return { ...mc, delivery: d, token: t };
  })();
  // demote creator
  await env.DB.prepare("UPDATE team_members SET role = 'viewer' WHERE team_id = ? AND user_id = ?").bind(team.id, carol.id).run();
  expect(await status(readPublicManagedDeliveryArtifact(env, token))).toBe(404);
  expect(await status(getManagedDeliveryUrls(env, alice, delivery.id))).toBe(403);
});

it('dependency space change blocks read', async () => {
  const { env } = harness;
  const { model, token } = await createPublic();
  await env.DB.prepare("UPDATE diagrams SET space='u:bob' WHERE id=?").bind(model.id).run();
  expect(await status(readPublicManagedDeliveryArtifact(env, token))).toBe(404);
});

it('authorized stale pinned artifact still serves bytes', async () => {
  const { env } = harness;
  const { model, token, delivery } = await createPublic();
  await saveDiagram(env, alice, model.id, 'model\nservice api "New"', model.version, true, model.revision);
  const art = await readPublicManagedDeliveryArtifact(env, token);
  const text = await art.object.text();
  expect(text).toContain('<svg');
  const row = await env.DB.prepare('SELECT artifact_sha256 FROM managed_deliveries WHERE id=?').bind(delivery.id).first<{artifact_sha256:string}>();
  expect(art.etag).toBe(`"${row!.artifact_sha256}"`);
});

it('expiry and revoke return 410', async () => {
  const { env } = harness;
  const { delivery, token } = await createPublic();
  await env.DB.prepare('UPDATE managed_deliveries SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, delivery.id).run();
  expect(await status(readPublicManagedDeliveryArtifact(env, token))).toBe(410);

  const { token: token2, delivery: delivery2 } = await createPublic('u:bob', bob);
  await revokeManagedDelivery(env, bob, delivery2.id, { expectedGeneration: delivery2.generation });
  expect(await status(readPublicManagedDeliveryArtifact(env, token2))).toBe(410);
});

it('public/private isolation', async () => {
  const { env } = harness;
  // private delivery cannot be read via public reader
  const { view, pin, revision } = await makeCapture();
  const priv = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Priv', expectedRevision: revision });
  // getManagedDeliveryUrls on private -> 409
  expect(await status(getManagedDeliveryUrls(env, alice, priv.id))).toBe(409);
  // random token -> 404
  expect(await status(readPublicManagedDeliveryArtifact(env, randomToken(32)))).toBe(404);
});

it('never leaks token in metadata, receipts, audit', async () => {
  const { env } = harness;
  const { delivery, token } = await createPublic();
  const meta = await (await import('../src/managed-deliveries.ts')).getManagedDelivery(env, alice, delivery.id);
  const json = JSON.stringify(meta);
  expect(json).not.toContain(token);
  const audit = await env.DB.prepare("SELECT context_json FROM audit_log WHERE operation IN ('delivery-create')").all<{context_json:string}>();
  for (const r of audit.results) {
    expect(r.context_json).not.toContain(token);
  }
  const receipts = await env.DB.prepare('SELECT result_json FROM idempotency_keys').all<{result_json:string}>();
  for (const r of receipts.results) {
    expect(r.result_json).not.toContain(token);
  }
  // urls contain token but metadata doesn't
  const urls = await getManagedDeliveryUrls(env, alice, delivery.id);
  expect(urls.viewerUrl).toContain(token);
});

it('missing artifact returns 410', async () => {
  const { env } = harness;
  const { delivery, token } = await createPublic();
  await env.DB.prepare('UPDATE managed_deliveries SET artifact_key = NULL WHERE id = ?').bind(delivery.id).run();
  expect(await status(readPublicManagedDeliveryArtifact(env, token))).toBe(410);
});

it('unauthorized viewer cannot learn private audience via URL recovery', async () => {
  const { env } = harness;
  const team = await createTeam(env, alice, 'Team');
  const space = teamSpace(team.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'viewer', 0)").bind(team.id, bob.id).run();
  const { view, pin, revision } = await makeCapture(space, alice);
  const priv = await createManagedDelivery(env, alice, view.id, { snapshotId: pin.id, label: 'Priv', expectedRevision: revision });
  // authorized writer retains private409
  expect(await status(getManagedDeliveryUrls(env, alice, priv.id))).toBe(409);
  // unauthorized viewer does not learn private state
  const viewerStatus = await status(getManagedDeliveryUrls(env, bob, priv.id));
  expect(viewerStatus).not.toBe(409);
  expect(viewerStatus).not.toBe(410);
});

it('unauthorized viewer cannot learn expired or revoked state via URL recovery', async () => {
  const { env } = harness;
  const team = await createTeam(env, alice, 'Team');
  const space = teamSpace(team.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'viewer', 0)").bind(team.id, bob.id).run();

  // expired public delivery
  const expired = await createPublic(space, alice);
  await env.DB.prepare('UPDATE managed_deliveries SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, expired.delivery.id).run();
  expect(await status(getManagedDeliveryUrls(env, alice, expired.delivery.id))).toBe(410);
  const expiredViewerStatus = await status(getManagedDeliveryUrls(env, bob, expired.delivery.id));
  expect(expiredViewerStatus).not.toBe(410);
  expect(expiredViewerStatus).not.toBe(409);

  // revoked public delivery in a separate space to avoid duplicate diagram names
  const team2 = await createTeam(env, alice, 'Team2');
  const space2 = teamSpace(team2.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'viewer', 0)").bind(team2.id, bob.id).run();
  const revoked = await createPublic(space2, alice);
  await revokeManagedDelivery(env, alice, revoked.delivery.id, { expectedGeneration: revoked.delivery.generation });
  expect(await status(getManagedDeliveryUrls(env, alice, revoked.delivery.id))).toBe(410);
  const revokedViewerStatus = await status(getManagedDeliveryUrls(env, bob, revoked.delivery.id));
  expect(revokedViewerStatus).not.toBe(410);
  expect(revokedViewerStatus).not.toBe(409);
});

it('refresh updates content and keeps token, reissue rotates token', async () => {
  const { env } = harness;
  const { delivery, token, view, pin, revision, model } = await (async () => {
    const mc = await createPublic();
    return mc;
  })();
  // new capture
  await saveDiagram(env, alice, model.id, 'model\nservice api "New"', model.version, true, model.revision);
  const viewRow2 = await access(env, alice, view.id, 'read');
  const pin2 = await captureSnapshot(env, alice, view.id, 'light');
  const revision2 = sourceRevision(viewRow2);
  // share stays same
  const beforeToken = token;
  const refreshed = await refreshManagedDelivery(env, alice, delivery.id, { snapshotId: pin2.id, expectedRevision: revision2, expectedGeneration: delivery.generation });
  expect(refreshed.generation).toBe(delivery.generation + 1);
  // token unchanged -> old public read should serve new? artifact changed but token same
  const art = await readPublicManagedDeliveryArtifact(env, token);
  const text = await art.object.text();
  expect(text).toContain('<svg');

  const urlsBefore = await getManagedDeliveryUrls(env, alice, delivery.id);
  const reissued = await reissueManagedDelivery(env, alice, delivery.id, { expectedGeneration: refreshed.generation });
  expect(reissued.generation).toBe(refreshed.generation + 1);
  const urlsAfter = await getManagedDeliveryUrls(env, alice, delivery.id);
  expect(urlsAfter.viewerUrl).not.toBe(urlsBefore.viewerUrl);
  // old token now invalid
  await expect(readPublicManagedDeliveryArtifact(env, token)).rejects.toThrow();
});

it('refresh preserves token, idempotency replay and unchanged old token', async () => {
  const { env } = harness;
  const { delivery, token, view, pin, revision } = await createPublic('u:bob', bob);
  const urlsBefore = await getManagedDeliveryUrls(env, bob, delivery.id);
  const idem = 'refreshreplaytoken';
  const r1 = await refreshManagedDelivery(env, bob, delivery.id, { snapshotId: pin.id, expectedRevision: revision, expectedGeneration: delivery.generation, idempotencyKey: idem });
  const r2 = await refreshManagedDelivery(env, bob, delivery.id, { snapshotId: pin.id, expectedRevision: revision, expectedGeneration: delivery.generation, idempotencyKey: idem });
  expect(r2.id).toBe(r1.id);
  expect(r2.generation).toBe(r1.generation);
  const urlsAfter = await getManagedDeliveryUrls(env, bob, delivery.id);
  expect(urlsAfter.viewerUrl).toBe(urlsBefore.viewerUrl);
  const art = await readPublicManagedDeliveryArtifact(env, token);
  expect(await art.object.text()).toContain('<svg');
});

it('refresh/reissue negative coverage: malformed, stale generation, and denied actor', async () => {
  const { env } = harness;
  const { delivery, pin, revision } = await createPublic();
  expect(await status(refreshManagedDelivery(env, alice, delivery.id, null))).toBe(400);
  expect(await status(refreshManagedDelivery(env, alice, delivery.id, { snapshotId: pin.id, expectedRevision: revision, expectedGeneration: delivery.generation, expiresInDays: 0 }))).toBe(400);
  expect(await status(reissueManagedDelivery(env, alice, delivery.id, null))).toBe(400);
  expect(await status(reissueManagedDelivery(env, alice, delivery.id, { expectedGeneration: delivery.generation, expiresInDays: 0 }))).toBe(400);

  // stale generation
  expect(await status(refreshManagedDelivery(env, alice, delivery.id, { snapshotId: pin.id, expectedRevision: revision, expectedGeneration: delivery.generation + 5 }))).toBe(409);
  expect(await status(reissueManagedDelivery(env, alice, delivery.id, { expectedGeneration: delivery.generation + 5 }))).toBe(409);

  // denied actor
  expect(await status(refreshManagedDelivery(env, bob, delivery.id, { snapshotId: pin.id, expectedRevision: revision, expectedGeneration: delivery.generation }))).not.toBe('ok');
  expect(await status(reissueManagedDelivery(env, bob, delivery.id, { expectedGeneration: delivery.generation }))).not.toBe('ok');
});

it('refresh/reissue negative coverage: revoked lifecycle', async () => {
  const { env } = harness;
  const r1 = await createPublic('u:bob', bob);
  await revokeManagedDelivery(env, bob, r1.delivery.id, { expectedGeneration: r1.delivery.generation });
  const revokedGen = r1.delivery.generation + 1;
  expect(await status(refreshManagedDelivery(env, bob, r1.delivery.id, { snapshotId: r1.pin.id, expectedRevision: r1.revision, expectedGeneration: revokedGen }))).toBe(410);
  expect(await status(reissueManagedDelivery(env, bob, r1.delivery.id, { expectedGeneration: revokedGen }))).toBe(410);
});

it('refresh/reissue negative coverage: expired lifecycle', async () => {
  const { env } = harness;
  const e1 = await createPublic('u:bob', bob);
  await env.DB.prepare('UPDATE managed_deliveries SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, e1.delivery.id).run();
  expect(await status(refreshManagedDelivery(env, bob, e1.delivery.id, { snapshotId: e1.pin.id, expectedRevision: e1.revision, expectedGeneration: e1.delivery.generation }))).toBe(410);
  expect(await status(reissueManagedDelivery(env, bob, e1.delivery.id, { expectedGeneration: e1.delivery.generation }))).toBe(410);
});

it('refresh/reissue negative coverage: creator demotion blocks refresh and reissue', async () => {
  const { env } = harness;
  const team = await createTeam(env, alice, 'TeamNeg');
  const space = teamSpace(team.id);
  await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(team.id, carol.id).run();
  const mc = await createPublic(space, carol);
  await env.DB.prepare("UPDATE team_members SET role = 'viewer' WHERE team_id = ? AND user_id = ?").bind(team.id, carol.id).run();
  expect(await status(refreshManagedDelivery(env, carol, mc.delivery.id, { snapshotId: mc.pin.id, expectedRevision: mc.revision, expectedGeneration: mc.delivery.generation }))).toBe(403);
  expect(await status(reissueManagedDelivery(env, carol, mc.delivery.id, { expectedGeneration: mc.delivery.generation }))).toBe(403);
});

it('refresh/reissue negative coverage: private delivery rejected by reissue', async () => {
  const { env } = harness;
  const privView = await (async () => {
    const model = await createDiagram(env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
    const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'architecture\nuse ./model.dg\nshow api');
    const viewRow = await access(env, alice, view.id, 'read');
    const pin = await captureSnapshot(env, alice, view.id, 'light');
    return { view, pin, revision: sourceRevision(viewRow) };
  })();
  const priv = await createManagedDelivery(env, alice, privView.view.id, { snapshotId: privView.pin.id, label: 'Priv', expectedRevision: privView.revision });
  expect(await status(reissueManagedDelivery(env, alice, priv.id, { expectedGeneration: priv.generation }))).toBe(409);
});
