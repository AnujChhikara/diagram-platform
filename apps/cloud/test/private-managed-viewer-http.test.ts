import { afterAll, beforeAll, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({
  themeSvgFor: vi.fn(async (_files: unknown, _entry: string, theme: string, source = false) => `<svg width="100" height="80"><text>${theme}</text>${source ? '<metadata id="dg-source"/>' : ''}</svg>`),
  viewerPng: vi.fn(async () => new Uint8Array([137, 80, 78, 71])),
}));
import worker from '../src/index.ts';
import { database, alice, bob } from './helpers/database.ts';
import { createDiagram } from '../src/diagrams.ts';
import { sha256, randomToken } from '../src/crypto.ts';
import { captureSnapshot } from '../src/render-snapshots.ts';
import { createManagedDelivery, revokeManagedDelivery } from '../src/managed-deliveries.ts';
import type { Env } from '../src/env.ts';

const APP = 'https://diagrams.test';
const LOCAL = 'http://localhost';
let harness: Awaited<ReturnType<typeof database>>;
let production: Env;
let enabled: Env;

async function makePrivate() {
  const row = await createDiagram(harness.env, alice, 'u:alice', `private-${randomToken(8)}.dg`, 'flow');
  const pin = await captureSnapshot(harness.env, alice, row.id, 'light');
  const delivery = await createManagedDelivery(harness.env, alice, row.id, {
    snapshotId: pin.id,
    label: 'Private site',
    audience: 'private',
    expectedRevision: row.revision,
  });
  return { row, pin, delivery };
}

beforeAll(async () => {
  harness = await database({ teamAccess: true });
  const { env } = harness;
  await env.DB.prepare('INSERT INTO sessions VALUES (?,?,?,?)').bind(await sha256('managed-alice'), alice.id, Date.now(), Date.now() + 3600000).run();
  await env.DB.prepare('INSERT INTO sessions VALUES (?,?,?,?)').bind(await sha256('managed-bob'), bob.id, Date.now(), Date.now() + 3600000).run();
  env.ASSETS = { fetch: async () => new Response('<html><head></head><body><div id="root"></div></body></html>') } as Fetcher;
  production = { ...env, APP_URL: APP } as Env;
  enabled = { ...production, V1_PUBLISHING_ENABLED: 'true' } as Env;
  vi.stubGlobal('HTMLRewriter', class { on() { return this; } transform(response: Response) { return response; } });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await harness?.close();
});

type Options = { as?: 'alice' | 'bob' | null; env?: Env; headers?: Record<string, string> };
function call(method: string, path: string, options: Options = {}) {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.as !== null) headers.cookie = `dg_session=managed-${options.as ?? 'alice'}`;
  const base = options.env === production ? APP : LOCAL;
  return worker.fetch(new Request(`${base}${path}`, { method, headers }), options.env ?? enabled);
}

it('keeps private managed viewer routes production-off unless the flag is explicitly true', async () => {
  const { delivery } = await makePrivate();
  for (const path of [`/deliveries/${delivery.id}/view`, `/api/v1/deliveries/${delivery.id}/viewer.svg`]) {
    expect((await call('GET', path, { env: production, as: 'alice' })).status).toBe(404);
  }
});

it('redirects signed-out private shell requests and denies signed-out SVG requests', async () => {
  const { delivery } = await makePrivate();
  const shell = await call('GET', `/deliveries/${delivery.id}/view`, { as: null });
  expect(shell.status).toBe(302);
  expect(shell.headers.get('location')).toContain('/auth/google?return=');
  const svg = await call('GET', `/api/v1/deliveries/${delivery.id}/viewer.svg`, { as: null });
  expect(svg.status).toBe(401);
});

it('keeps other accounts out of private managed viewer transport', async () => {
  const { delivery } = await makePrivate();
  expect((await call('GET', `/deliveries/${delivery.id}/view`, { as: 'bob' })).status).toBe(403);
  expect((await call('GET', `/api/v1/deliveries/${delivery.id}/viewer.svg`, { as: 'bob' })).status).toBe(403);
});

it('serves the private shell and actual SVG to an authorized reader', async () => {
  const { delivery } = await makePrivate();
  const svg = await call('GET', `/api/v1/deliveries/${delivery.id}/viewer.svg`, { as: 'alice' });
  expect(svg.status).toBe(200);
  expect(svg.headers.get('cache-control')).toBe('no-store');
  expect(await svg.text()).toContain('<svg');
  const shell = await call('GET', `/deliveries/${delivery.id}/view`, { as: 'alice' });
  expect(shell.status).toBe(200);
  expect(shell.headers.get('content-type')).toContain('text/html');
});

it('does not return 304 for expired or revoked deliveries with a matching If-None-Match', async () => {
  const expiredCase = await makePrivate();
  const expiredFirst = await call('GET', `/api/v1/deliveries/${expiredCase.delivery.id}/viewer.svg`, { as: 'alice' });
  const expiredEtag = expiredFirst.headers.get('etag')!;
  await harness.env.DB.prepare('UPDATE managed_deliveries SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, expiredCase.delivery.id).run();
  const expired = await call('GET', `/api/v1/deliveries/${expiredCase.delivery.id}/viewer.svg`, { as: 'alice', headers: { 'if-none-match': expiredEtag } });
  expect(expired.status).toBe(410);
  expect(expired.status).not.toBe(304);

  const revokedCase = await makePrivate();
  const revokedFirst = await call('GET', `/api/v1/deliveries/${revokedCase.delivery.id}/viewer.svg`, { as: 'alice' });
  const revokedEtag = revokedFirst.headers.get('etag')!;
  await revokeManagedDelivery(harness.env, alice, revokedCase.delivery.id, { expectedGeneration: revokedCase.delivery.generation });
  const revoked = await call('GET', `/api/v1/deliveries/${revokedCase.delivery.id}/viewer.svg`, { as: 'alice', headers: { 'if-none-match': revokedEtag } });
  expect(revoked.status).toBe(410);
  expect(revoked.status).not.toBe(304);
});

it('does not return 304 after current permission loss with a matching If-None-Match', async () => {
  const { row, delivery } = await makePrivate();
  const first = await call('GET', `/api/v1/deliveries/${delivery.id}/viewer.svg`, { as: 'alice' });
  const etag = first.headers.get('etag')!;
  await harness.env.DB.prepare('UPDATE diagrams SET space = ? WHERE id = ?').bind('u:bob', row.id).run();
  const lost = await call('GET', `/api/v1/deliveries/${delivery.id}/viewer.svg`, { as: 'alice', headers: { 'if-none-match': etag } });
  expect([403, 404]).toContain(lost.status);
  expect(lost.status).not.toBe(304);
});