import { afterAll, beforeAll, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({
 themeSvgFor: vi.fn(async (_files: unknown, _entry: string, theme: string, source = false) => `<svg width="100" height="80"><text>${theme}</text>${source ? '<metadata id="dg-source"/>' : ''}</svg>`),
 viewerPng: vi.fn(async () => new Uint8Array([137,80,78,71])),
}));
import worker from '../src/index.ts';
import { database, alice, bob } from './helpers/database.ts';
import { createDiagram, setShare } from '../src/diagrams.ts';
import { sha256 } from '../src/crypto.ts';
import { captureSnapshot } from '../src/render-snapshots.ts';
import type { Env } from '../src/env.ts';

const APP = 'https://diagrams.test';
const LOCAL = 'http://localhost';
const carol = { id: 'carol', email: 'carol@example.test', name: 'Carol', avatarUrl: null };
let harness: Awaited<ReturnType<typeof database>>;
let production: Env;
let enabled: Env;

beforeAll(async () => {
 harness = await database({ teamAccess: true });
 const { env } = harness;
 const session = async (token: string, userId: string) => env.DB.prepare('INSERT INTO sessions VALUES (?,?,?,?)').bind(await sha256(token), userId, Date.now(), Date.now()+3600000).run();
 await env.DB.prepare('INSERT INTO users VALUES (?,?,?,?,NULL,0,0)').bind(carol.id, carol.id, carol.email, carol.name).run();
 await env.DB.prepare('INSERT OR REPLACE INTO account_plan_assignments (user_id, plan_id) VALUES (?, ?)').bind(carol.id, 'contact').run();
 await session('publications-alice', alice.id);
 await session('publications-bob', bob.id);
 await session('publications-carol', carol.id);
 await env.DB.prepare("INSERT INTO teams VALUES ('pubteam','Team','alice',0)").run();
 await env.DB.prepare("INSERT INTO team_members VALUES ('pubteam','alice','owner',0)").run();
 await env.DB.prepare("INSERT INTO team_members VALUES ('pubteam','carol','viewer',0)").run();
 env.ASSETS = { fetch: async () => new Response('<html><head></head><body><div id="root"></div></body></html>') } as Fetcher;
 production = { ...env, APP_URL: APP };
 enabled = { ...production, V1_PUBLISHING_ENABLED: 'true' };
 vi.stubGlobal('HTMLRewriter', class { on() { return this; } transform(response: Response) { return response; } });
});
afterAll(async () => { vi.unstubAllGlobals(); await harness?.close(); });

type Options = { as?: 'alice' | 'bob' | 'carol' | null; origin?: string | null; body?: unknown; env?: Env; base?: string };
function call(method: string, path: string, options: Options = {}) {
 const headers: Record<string, string> = {};
 if (options.as !== null) headers.cookie = `dg_session=publications-${options.as ?? 'alice'}`;
 if (options.origin !== undefined && options.origin !== null) headers.origin = options.origin;
 if (options.body !== undefined) headers['content-type'] = 'application/json';
 const base = options.base ?? (options.env === production ? APP : LOCAL);
 return worker.fetch(new Request(`${base}${path}`, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) }), options.env ?? enabled);
}
const write = (method: string, path: string, body?: unknown, options: Options = {}) => call(method, path, { origin: LOCAL, body, ...options });
const count = async (diagramId: string) => (await harness.env.DB.prepare('SELECT COUNT(*) AS n FROM publication_drafts WHERE diagram_id = ?').bind(diagramId).first<{ n: number }>())!.n;
const website = { destinationType: 'website', label: 'Team site', revisionPolicy: 'latest' };

it('keeps all five publication routes production-off unless the flag is explicitly true', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'gate.dg', 'flow');
 const draft = await write('POST', `/api/v1/diagrams/${row.id}/publications`, website);
 expect(draft.status).toBe(201);
 const { draft: created } = await draft.json() as { draft: { id: string } };
 const routes: [string, string, unknown?][] = [
  ['GET', `/api/v1/diagrams/${row.id}/publications`],
  ['POST', `/api/v1/diagrams/${row.id}/publications`, website],
  ['GET', `/api/v1/publications/${created.id}`],
  ['DELETE', `/api/v1/publications/${created.id}`],
  ['GET', `/api/diagrams/${row.id}/snapshots`],
 ];
 for (const [method, path, body] of routes) {
  expect((await call(method, path, { env: production, origin: APP, body, as: null })).status).toBe(404);
  expect((await call(method, path, { env: production, origin: APP, body })).status).toBe(404);
 }
 expect((await call('GET', `/api/v1/diagrams/${row.id}/publications`, { env: enabled })).status).toBe(200);
 expect((await call('GET', `/api/diagrams/${row.id}/snapshots`, { env: enabled })).status).toBe(200);
});

it('requires an account on every route and keeps other accounts out with 404', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'auth.dg', 'flow');
 const draft = await (await write('POST', `/api/v1/diagrams/${row.id}/publications`, website)).json() as { draft: { id: string } };
 expect((await call('GET', `/api/v1/diagrams/${row.id}/publications`, { as: null })).status).toBe(401);
 expect((await call('GET', `/api/diagrams/${row.id}/snapshots`, { as: null })).status).toBe(401);
 expect((await call('GET', `/api/v1/diagrams/${row.id}/publications`, { as: 'bob' })).status).toBe(404);
 expect((await write('POST', `/api/v1/diagrams/${row.id}/publications`, website, { as: 'bob' })).status).toBe(404);
 expect((await call('GET', `/api/v1/publications/${draft.draft.id}`, { as: 'bob' })).status).toBe(404);
 expect((await write('DELETE', `/api/v1/publications/${draft.draft.id}`, undefined, { as: 'bob' })).status).toBe(404);
 expect((await call('GET', `/api/diagrams/${row.id}/snapshots`, { as: 'bob' })).status).toBe(404);
 expect(await count(row.id)).toBe(1);
});

it('lets a viewer read drafts and metadata but not create or delete them', async () => {
 const row = await createDiagram(harness.env, alice, 't:pubteam', 'shared.dg', 'flow');
 const created = await (await write('POST', `/api/v1/diagrams/${row.id}/publications`, website)).json() as { draft: { id: string } };
 const list = await call('GET', `/api/v1/diagrams/${row.id}/publications`, { as: 'carol' });
 expect(list.status).toBe(200);
 expect(await list.json()).toMatchObject({ drafts: [{ id: created.draft.id, label: 'Team site', published: false }], diagram: { id: row.id, name: 'shared.dg', role: 'viewer' } });
 expect((await call('GET', `/api/v1/publications/${created.draft.id}`, { as: 'carol' })).status).toBe(200);
 const denied = await write('POST', `/api/v1/diagrams/${row.id}/publications`, website, { as: 'carol' });
 expect(denied.status).toBe(403);
 expect((await write('DELETE', `/api/v1/publications/${created.draft.id}`, undefined, { as: 'carol' })).status).toBe(403);
 expect(await count(row.id)).toBe(1);
});

it('requires a same-origin request for create and delete', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'origin.dg', 'flow');
 const path = `/api/v1/diagrams/${row.id}/publications`;
 expect((await call('POST', path, { origin: 'https://attacker.test', body: website })).status).toBe(403);
 expect((await call('POST', path, { origin: null, body: website })).status).toBe(403);
 expect(await count(row.id)).toBe(0);
 const draft = await (await write('POST', path, website)).json() as { draft: { id: string } };
 expect((await call('DELETE', `/api/v1/publications/${draft.draft.id}`, { origin: 'https://attacker.test' })).status).toBe(403);
 expect((await call('DELETE', `/api/v1/publications/${draft.draft.id}`, { origin: null })).status).toBe(403);
 expect(await count(row.id)).toBe(1);
});

it('rejects unknown body fields and keeps helper validation messages', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'body.dg', 'flow');
 const path = `/api/v1/diagrams/${row.id}/publications`;
 const unknown = await write('POST', path, { ...website, unexpected: true });
 expect(unknown.status).toBe(400);
 expect((await unknown.json() as { error: string }).error).toContain('unknown field');
 const markup = await write('POST', path, { ...website, label: '<b>x</b>' });
 expect(markup.status).toBe(400);
 expect((await markup.json() as { error: string }).error).toContain('label must be');
 expect(await count(row.id)).toBe(0);
});

it('replays a duplicate create with the same key as one draft', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'retry.dg', 'flow');
 const path = `/api/v1/diagrams/${row.id}/publications`;
 const input = { ...website, idempotencyKey: 'same-key-1' };
 const first = await write('POST', path, input);
 const second = await write('POST', path, input);
 expect(first.status).toBe(201);
 expect(second.status).toBe(201);
 const a = await first.json() as { draft: { id: string } };
 const b = await second.json() as { draft: { id: string } };
 expect(b.draft.id).toBe(a.draft.id);
 expect(await count(row.id)).toBe(1);
});

it('lists frozen captures with metadata only, newest first', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'captures.dg', 'flow');
 const token = (await setShare(harness.env, alice, row.id, true))!;
 const older = await captureSnapshot(harness.env, alice, row.id, 'light');
 await new Promise((resolve) => setTimeout(resolve, 5));
 const newer = await captureSnapshot(harness.env, alice, row.id, 'dark', true);
 const response = await call('GET', `/api/diagrams/${row.id}/snapshots`);
 expect(response.status).toBe(200);
 const text = await response.text();
 const body = JSON.parse(text) as { snapshots: { id: string; revision: string; theme: string; createdAt: number }[] };
 expect(Object.keys(body)).toEqual(['snapshots']);
 expect(body.snapshots.map((snapshot) => snapshot.id)).toEqual([newer.id, older.id]);
 for (const snapshot of body.snapshots) expect(Object.keys(snapshot).sort()).toEqual(['createdAt', 'id', 'revision', 'theme']);
 expect(body.snapshots[0]).toMatchObject({ theme: 'dark' });
 expect(body.snapshots[1]).toMatchObject({ theme: 'light' });
 expect(text).not.toContain(token);
 expect(text).not.toContain(await sha256(token));
 expect(text).not.toContain('users/');
 expect(text).not.toContain('renders/');
 expect(text).not.toContain('<svg');
 expect(text).not.toContain('"source"');
 expect(text).not.toContain('"files"');
});

it('reports a draft as unavailable after its pinned capture is deleted', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'pinned.dg', 'flow');
 const pin = await captureSnapshot(harness.env, alice, row.id, 'light');
 const path = `/api/v1/diagrams/${row.id}/publications`;
 const created = await (await write('POST', path, { destinationType: 'notion', label: 'Frozen view', revisionPolicy: 'pinned', snapshotId: pin.id })).json() as { draft: { id: string } };
 expect((await write('DELETE', `/api/diagrams/${row.id}/snapshots/${pin.id}`)).status).toBe(204);
 const draft = await (await call('GET', `/api/v1/publications/${created.draft.id}`)).json() as { draft: { status: string; snapshotId: string; published: boolean } };
 expect(draft.draft).toMatchObject({ status: 'unavailable', snapshotId: pin.id, published: false });
 const list = await (await call('GET', path)).json() as { drafts: { status: string }[] };
 expect(list.drafts[0]).toMatchObject({ status: 'unavailable' });
});

it('deletes a draft with 204 and serves private, non-framable responses', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'delete.dg', 'flow');
 const created = await (await write('POST', `/api/v1/diagrams/${row.id}/publications`, website)).json() as { draft: { id: string } };
 const readResponse = await call('GET', `/api/v1/diagrams/${row.id}/publications`);
 const snapshots = await call('GET', `/api/diagrams/${row.id}/snapshots`);
 for (const response of [readResponse, snapshots]) {
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(response.headers.get('x-frame-options')).toBe('DENY');
 }
 const removed = await write('DELETE', `/api/v1/publications/${created.draft.id}`);
 expect(removed.status).toBe(204);
 expect(removed.headers.get('x-frame-options')).toBe('DENY');
 expect((await call('GET', `/api/v1/publications/${created.draft.id}`)).status).toBe(404);
});

it('protects the publishing page on the server before the client router runs', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'page.dg', 'flow');
 const anonymous = await call('GET', `/diagrams/${row.id}/publishing`, { as: null });
 expect(anonymous.status).toBe(302);
 expect(anonymous.headers.get('location')).toContain('/auth/google');
 const signed = await call('GET', `/diagrams/${row.id}/publishing`);
 expect(signed.status).toBe(200);
 expect(signed.headers.get('cache-control')).toContain('no-store');
 expect(signed.headers.get('x-frame-options')).toBe('DENY');
});
