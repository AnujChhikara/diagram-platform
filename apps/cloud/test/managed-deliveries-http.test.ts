import { afterAll, beforeAll, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({
  themeSvgFor: vi.fn(async (_files: unknown, _entry: string, theme: string, source = false) => `<svg width="100" height="80"><text>${theme}</text>${source ? '<metadata id="dg-source"/>' : ''}</svg>`),
  viewerPng: vi.fn(async () => new Uint8Array([137,80,78,71])),
}));
import worker from '../src/index.ts';
import { database, alice, bob } from './helpers/database.ts';
import { createDiagram, setShare } from '../src/diagrams.ts';
import { sha256, base64url } from '../src/crypto.ts';
import { captureSnapshot } from '../src/render-snapshots.ts';
import type { Env } from '../src/env.ts';

const APP = 'https://diagrams.test';
const LOCAL = 'http://localhost';
const carol = { id: 'carol', email: 'carol@example.test', name: 'Carol', avatarUrl: null };
const dummyKey = base64url(new Uint8Array(32).fill(7));
let harness: Awaited<ReturnType<typeof database>>;
let production: Env;
let enabled: Env;

beforeAll(async () => {
  harness = await database({ teamAccess: true });
  const { env } = harness;
  const session = async (token: string, userId: string) => env.DB.prepare('INSERT INTO sessions VALUES (?,?,?,?)').bind(await sha256(token), userId, Date.now(), Date.now()+3600000).run();
  await env.DB.prepare('INSERT INTO users VALUES (?,?,?,?,NULL,0,0)').bind(carol.id, carol.id, carol.email, carol.name).run();
  await env.DB.prepare('INSERT OR REPLACE INTO account_plan_assignments (user_id, plan_id) VALUES (?, ?)').bind(carol.id, 'contact').run();
  await session('managed-alice', alice.id);
  await session('managed-bob', bob.id);
  await session('managed-carol', carol.id);
  env.DELIVERY_TOKEN_KEYS = JSON.stringify({ '1': dummyKey });
  env.DELIVERY_TOKEN_KEY_VERSION = '1';
  env.ASSETS = { fetch: async () => new Response('<html><head></head><body><div id="root"></div></body></html>') } as Fetcher;
  production = { ...env, APP_URL: APP };
  enabled = { ...production, V1_PUBLISHING_ENABLED: 'true' };
  vi.stubGlobal('HTMLRewriter', class { on() { return this; } transform(response: Response) { return response; } });
});
afterAll(async () => { vi.unstubAllGlobals(); await harness?.close(); });

type Options = { as?: 'alice' | 'bob' | 'carol' | null; origin?: string | null; body?: unknown; env?: Env; base?: string };
function call(method: string, path: string, options: Options = {}) {
  const headers: Record<string, string> = {};
  if (options.as !== null) headers.cookie = `dg_session=managed-${options.as ?? 'alice'}`;
  if (options.origin !== undefined && options.origin !== null) headers.origin = options.origin;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const base = options.base ?? (options.env === production ? APP : LOCAL);
  return worker.fetch(new Request(`${base}${path}`, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) }), options.env ?? enabled);
}
const write = (method: string, path: string, body?: unknown, options: Options = {}) => call(method, path, { origin: LOCAL, body, ...options });

it('keeps managed delivery routes production-off unless the flag is explicitly true', async () => {
  const row = await createDiagram(harness.env, alice, 'u:alice', 'gate.dg', 'flow');
  const paths: [string, string][] = [
    ['GET', `/api/v1/diagrams/${row.id}/deliveries`],
    ['POST', `/api/v1/diagrams/${row.id}/deliveries`],
    ['GET', `/api/v1/deliveries/${row.id}`],
    ['GET', `/api/v1/deliveries/${row.id}/urls`],
    ['POST', `/api/v1/deliveries/${row.id}/refresh`],
    ['POST', `/api/v1/deliveries/${row.id}/reissue`],
    ['POST', `/api/v1/deliveries/${row.id}/revoke`],
  ];
  for (const [method, path] of paths) {
    const body = method === 'GET' ? undefined : {};
    expect((await call(method, path, { env: production, origin: APP, body, as: null })).status).toBe(404);
    expect((await call(method, path, { env: production, origin: APP, body, as: 'alice' })).status).toBe(404);
  }
  // local flag on works
  await setShare(harness.env, alice, row.id, true);
  const pin = await captureSnapshot(harness.env, alice, row.id, 'light');
  const created = await write('POST', `/api/v1/diagrams/${row.id}/deliveries`, { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision });
  expect(created.status).toBe(201);
});

it('requires an account on every route', async () => {
  const row = await createDiagram(harness.env, alice, 'u:alice', 'auth.dg', 'flow');
  await setShare(harness.env, alice, row.id, true);
  const pin = await captureSnapshot(harness.env, alice, row.id, 'light');
  const created = await (await write('POST', `/api/v1/diagrams/${row.id}/deliveries`, { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision })).json() as { delivery: { id: string; generation: number } };
  const paths: [string, string][] = [
    ['GET', `/api/v1/diagrams/${row.id}/deliveries`],
    ['GET', `/api/v1/deliveries/${created.delivery.id}`],
    ['GET', `/api/v1/deliveries/${created.delivery.id}/urls`],
  ];
  for (const [method, path] of paths) {
    expect((await call(method, path, { as: null })).status).toBe(401);
  }
  expect((await write('POST', `/api/v1/deliveries/${created.delivery.id}/revoke`, { expectedGeneration: created.delivery.generation }, { as: null })).status).toBe(401);
});

it('keeps other accounts out with 404', async () => {
  const row = await createDiagram(harness.env, alice, 'u:alice', 'foreign.dg', 'flow');
  await setShare(harness.env, alice, row.id, true);
  const pin = await captureSnapshot(harness.env, alice, row.id, 'light');
  const created = await (await write('POST', `/api/v1/diagrams/${row.id}/deliveries`, { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision })).json() as { delivery: { id: string } };
  expect((await call('GET', `/api/v1/diagrams/${row.id}/deliveries`, { as: 'bob' })).status).toBe(404);
  expect((await call('GET', `/api/v1/deliveries/${created.delivery.id}`, { as: 'bob' })).status).toBe(404);
  expect((await call('GET', `/api/v1/deliveries/${created.delivery.id}/urls`, { as: 'bob' })).status).toBe(404);
});

it('requires same-origin for mutations', async () => {
  const row = await createDiagram(harness.env, alice, 'u:alice', 'origin.dg', 'flow');
  await setShare(harness.env, alice, row.id, true);
  const pin = await captureSnapshot(harness.env, alice, row.id, 'light');
  const path = `/api/v1/diagrams/${row.id}/deliveries`;
  expect((await call('POST', path, { origin: 'https://attacker.test', body: { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision } })).status).toBe(403);
  expect((await call('POST', path, { origin: null, body: { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision } })).status).toBe(403);
  const created = await (await write('POST', path, { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision })).json() as { delivery: { id: string; generation: number } };
  expect((await call('POST', `/api/v1/deliveries/${created.delivery.id}/revoke`, { origin: 'https://attacker.test', body: { expectedGeneration: created.delivery.generation } })).status).toBe(403);
  expect((await call('POST', `/api/v1/deliveries/${created.delivery.id}/revoke`, { origin: null, body: { expectedGeneration: created.delivery.generation } })).status).toBe(403);
});

it('rejects malformed payloads', async () => {
  const row = await createDiagram(harness.env, alice, 'u:alice', 'body.dg', 'flow');
  await setShare(harness.env, alice, row.id, true);
  const pin = await captureSnapshot(harness.env, alice, row.id, 'light');
  const path = `/api/v1/diagrams/${row.id}/deliveries`;
  const unknown = await write('POST', path, { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision, unexpected: true });
  expect(unknown.status).toBe(400);
  const missing = await write('POST', path, { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true });
  expect(missing.status).toBe(400);
  const badRevoke = await (async () => {
    const created = await (await write('POST', path, { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision })).json() as { delivery: { id: string; generation: number } };
    return write('POST', `/api/v1/deliveries/${created.delivery.id}/revoke`, { expectedGeneration: 'nope' });
  })();
  expect(badRevoke.status).toBe(400);
});

it('bounds list limit at the HTTP boundary', async () => {
  const row = await createDiagram(harness.env, alice, 'u:alice', 'bounds.dg', 'flow');
  await setShare(harness.env, alice, row.id, true);
  const pin = await captureSnapshot(harness.env, alice, row.id, 'light');
  await write('POST', `/api/v1/diagrams/${row.id}/deliveries`, { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision });
  const path = `/api/v1/diagrams/${row.id}/deliveries`;
  expect((await call('GET', `${path}?limit=1.5`)).status).toBe(400);
  expect((await call('GET', `${path}?limit=`)).status).toBe(400);
  const ok = await call('GET', `${path}?limit=999`);
  expect(ok.status).toBe(200);
  const body = await ok.json() as { deliveries?: unknown[]; items?: unknown[] };
  expect((body.deliveries ?? body.items ?? []).length).toBeLessThanOrEqual(5);
});

it('runs a good delivery lifecycle', async () => {
  const row = await createDiagram(harness.env, alice, 'u:alice', 'lifecycle.dg', 'flow');
  await setShare(harness.env, alice, row.id, true);
  const pin = await captureSnapshot(harness.env, alice, row.id, 'light');
  const createdRes = await write('POST', `/api/v1/diagrams/${row.id}/deliveries`, { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision });
  expect(createdRes.status).toBe(201);
  const { delivery } = await createdRes.json() as { delivery: { id: string; generation: number; lifecycle: string } };
  expect(delivery.lifecycle).toBe('active');

  const listRes = await call('GET', `/api/v1/diagrams/${row.id}/deliveries`);
  expect(listRes.status).toBe(200);
  const listBody = await listRes.json() as { deliveries?: { id: string }[]; items?: { id: string }[] };
  const listed = listBody.deliveries ?? listBody.items ?? [];
  expect(listed.map((d) => d.id)).toContain(delivery.id);

  const getRes = await call('GET', `/api/v1/deliveries/${delivery.id}`);
  expect(getRes.status).toBe(200);

  const urlsRes = await call('GET', `/api/v1/deliveries/${delivery.id}/urls`);
  expect(urlsRes.status).toBe(200);
  const urlsBody = await urlsRes.json() as { viewerUrl?: string; urls?: { viewerUrl?: string } };
  const viewerUrl = urlsBody.viewerUrl ?? urlsBody.urls?.viewerUrl;
  expect(viewerUrl).toContain('/p/');

  // refresh
  const pin2 = await captureSnapshot(harness.env, alice, row.id, 'dark');
  const refreshRes = await write('POST', `/api/v1/deliveries/${delivery.id}/refresh`, { snapshotId: pin2.id, expectedRevision: row.revision, expectedGeneration: delivery.generation });
  expect(refreshRes.status).toBe(200);
  const { delivery: refreshed } = await refreshRes.json() as { delivery: { generation: number } };
  expect(refreshed.generation).toBe(delivery.generation + 1);

  // reissue
  const reissueRes = await write('POST', `/api/v1/deliveries/${delivery.id}/reissue`, { expectedGeneration: refreshed.generation });
  expect(reissueRes.status).toBe(200);
  const { delivery: reissued } = await reissueRes.json() as { delivery: { generation: number } };
  expect(reissued.generation).toBe(refreshed.generation + 1);

  // revoke
  const revokeRes = await write('POST', `/api/v1/deliveries/${delivery.id}/revoke`, { expectedGeneration: reissued.generation });
  expect(revokeRes.status).toBe(200);
  const { delivery: revoked } = await revokeRes.json() as { delivery: { lifecycle: string } };
  expect(revoked.lifecycle).toBe('revoked');
});
