import { afterAll, beforeAll, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({
  themeSvgFor: vi.fn(async (_files: unknown, _entry: string, theme: string, source = false) => `<svg width="100" height="80"><text>${theme}</text>${source ? '<metadata id="dg-source"/>' : ''}</svg>`),
  viewerPng: vi.fn(async () => new Uint8Array([137,80,78,71])),
}));
import worker from '../src/index.ts';
import { database, alice } from './helpers/database.ts';
import { createDiagram, setShare } from '../src/diagrams.ts';
import { sha256, base64url, randomToken } from '../src/crypto.ts';
import { captureSnapshot } from '../src/render-snapshots.ts';
import { createManagedDelivery } from '../src/managed-deliveries.ts';
import { readDeliveryKeyring, decryptDeliveryToken } from '../src/delivery-crypto.ts';
import type { Env } from '../src/env.ts';

const APP = 'https://diagrams.test';
const LOCAL = 'http://localhost';
const dummyKey = base64url(new Uint8Array(32).fill(7));
let harness: Awaited<ReturnType<typeof database>>;
let production: Env;
let enabled: Env;

async function makeToken() {
  const row = await createDiagram(harness.env, alice, 'u:alice', `mv-${randomToken(8)}.dg`, 'flow');
  await setShare(harness.env, alice, row.id, true);
  const pin = await captureSnapshot(harness.env, alice, row.id, 'light');
  const delivery = await createManagedDelivery(harness.env, alice, row.id, { snapshotId: pin.id, label: 'Site', audience: 'public', acknowledgePublic: true, expectedRevision: row.revision });
  const dbRow = await harness.env.DB.prepare('SELECT token_envelope FROM managed_deliveries WHERE id = ?').bind(delivery.id).first<{ token_envelope: string }>();
  const keyring = await readDeliveryKeyring(harness.env);
  const token = await decryptDeliveryToken(keyring, JSON.parse(dbRow!.token_envelope), { publicationId: delivery.id, diagramId: row.id });
  return { row, pin, delivery, token };
}

beforeAll(async () => {
  harness = await database({ teamAccess: true });
  const { env } = harness;
  await env.DB.prepare('INSERT INTO sessions VALUES (?,?,?,?)').bind(await sha256('managed-alice'), alice.id, Date.now(), Date.now()+3600000).run();
  env.DELIVERY_TOKEN_KEYS = JSON.stringify({ '1': dummyKey });
  env.DELIVERY_TOKEN_KEY_VERSION = '1';
  env.ASSETS = { fetch: async () => new Response('<html><head></head><body><div id="root"></div></body></html>') } as Fetcher;
  production = { ...env, APP_URL: APP } as Env;
  enabled = { ...production, V1_PUBLISHING_ENABLED: 'true' } as Env;
  vi.stubGlobal('HTMLRewriter', class { on() { return this; } transform(response: Response) { return response; } });
});
afterAll(async () => { vi.unstubAllGlobals(); await harness?.close(); });

type Options = { as?: 'alice' | null; env?: Env; headers?: Record<string,string> };
function call(method: string, path: string, options: Options = {}) {
  const headers: Record<string,string> = { ...(options.headers ?? {}) };
  if (options.as !== null) headers.cookie = 'dg_session=managed-alice';
  return worker.fetch(new Request(`${(options.env === production ? APP : (options.env?.APP_URL ?? 'http://localhost'))}${path}`, { method, headers }), options.env ?? enabled);
}

it('keeps managed viewer routes production-off unless the flag is explicitly true', async () => {
  const { token } = await makeToken();
  for (const path of [`/p/${token}`, `/p/${token}.svg`]) {
    expect((await call('GET', path, { env: production })).status).toBe(404);
  }
});

it('rejects malformed and unknown tokens', async () => {
  expect((await call('GET', '/p/!!!', { env: enabled })).status).toBe(404);
  const unknown = randomToken(32);
  expect((await call('GET', `/p/${unknown}`, { env: enabled })).status).toBe(404);
  expect((await call('GET', `/p/${unknown}.svg`, { env: enabled })).status).toBe(404);
});

it('serves live token SVG and shell', async () => {
  const { token } = await makeToken();
  const svg = await call('GET', `/p/${token}.svg`, { env: enabled });
  expect(svg.status).toBe(200);
  expect(svg.headers.get('cache-control')).toBe('no-store');
  expect(await svg.text()).toContain('<svg');
  const shell = await call('GET', `/p/${token}`, { env: enabled });
  expect(shell.status).toBe(200);
  expect(shell.headers.get('content-type')).toContain('text/html');
});

it('keeps SVG output source-free', async () => {
  const { token } = await makeToken();
  const svg = await call('GET', `/p/${token}.svg`, { env: enabled });
  expect(await svg.text()).not.toContain('dg-source');
});

it('invalidates parent share revocation even with matching If-None-Match', async () => {
  const { token, row } = await makeToken();
  const first = await call('GET', `/p/${token}.svg`, { env: enabled });
  const etag = first.headers.get('etag')!;
  await setShare(harness.env, alice, row.id, false);
  const revoked = await call('GET', `/p/${token}.svg`, { env: enabled, headers: { 'if-none-match': etag } });
  expect(revoked.status).not.toBe(304);
  expect([404,410]).toContain(revoked.status);
});

it('invalidates expiry and revocation', async () => {
  const { token, delivery } = await makeToken();
  await harness.env.DB.prepare('UPDATE managed_deliveries SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, delivery.id).run();
  expect((await call('GET', `/p/${token}.svg`, { env: enabled })).status).toBe(410);

  const second = await makeToken();
  await (await import('../src/managed-deliveries.ts')).revokeManagedDelivery(harness.env, alice, second.delivery.id, { expectedGeneration: second.delivery.generation });
  expect((await call('GET', `/p/${second.token}.svg`, { env: enabled })).status).toBe(410);
});

it('supports HEAD for the shell', async () => {
  const { token } = await makeToken();
  const head = await call('HEAD', `/p/${token}`, { env: enabled });
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
});

it('applies security headers', async () => {
  const { token } = await makeToken();
  const svg = await call('GET', `/p/${token}.svg`, { env: enabled });
  expect(svg.headers.get('x-content-type-options')).toBe('nosniff');
  expect(svg.headers.get('referrer-policy')).toBe('no-referrer');
  expect(svg.headers.get('content-security-policy')).toContain("default-src 'none'");
  const shell = await call('GET', `/p/${token}`, { env: enabled });
  expect(shell.headers.get('x-frame-options')).toBeNull();
  expect(shell.headers.get('content-security-policy')).toContain('frame-ancestors');
});