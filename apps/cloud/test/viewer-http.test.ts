import { afterAll, beforeAll, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({
 themeSvgFor: vi.fn(async (_files: unknown, _entry: string, theme: string, source = false) => `<svg width="100" height="80"><text>${theme}</text>${source ? '<metadata id="dg-source"/>' : ''}</svg>`),
 viewerPng: vi.fn(async () => new Uint8Array([137,80,78,71])),
}));
import worker from '../src/index.ts';
import { database, alice } from './helpers/database.ts';
import { createDiagram, setShare } from '../src/diagrams.ts';
import { sha256 } from '../src/crypto.ts';
import { captureSnapshot } from '../src/render-snapshots.ts';
let harness: Awaited<ReturnType<typeof database>>;
const cookie = 'dg_session=viewer-test-session';
beforeAll(async () => {
 harness = await database();
 await harness.env.DB.prepare('INSERT INTO sessions VALUES (?,?,?,?)').bind(await sha256('viewer-test-session'), alice.id, Date.now(), Date.now()+3600000).run();
 harness.env.ASSETS = { fetch: async () => new Response('<html><head></head><body><div id="root"></div></body></html>') } as Fetcher;
 vi.stubGlobal('HTMLRewriter', class { on() { return this; } transform(response: Response) { return response; } });
});
afterAll(async () => { vi.unstubAllGlobals(); await harness?.close(); });
function request(path: string, headers: Record<string,string> = {}) { return worker.fetch(new Request(`http://localhost${path}`, { headers: { cookie, ...headers } }), harness.env); }
it('serves source-free private SVG, ETags and conditional responses only after authentication', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'private.dg', 'flow');
 const path = `/api/diagrams/${row.id}/viewer.svg?theme=dark`;
 const first = await request(path);
 expect(first.status).toBe(200); expect(first.headers.get('cache-control')).toContain('no-store');
 expect(await first.text()).not.toContain('dg-source');
 const etag = first.headers.get('etag')!; expect(etag).toMatch(/^"[\w-]{43}"$/);
 const cached = await request(path, { 'if-none-match': etag }); expect(cached.status).toBe(304);
 const denied = await request(path, { cookie: '', 'if-none-match': etag }); expect(denied.status).toBe(401);
});
it('keeps private pages unframeable, allows only valid public embed pages, and blocks revoked pinned images', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'public.dg', 'flow');
 const token = (await setShare(harness.env, alice, row.id, true))!;
 const pin = await captureSnapshot(harness.env, alice, row.id, 'light', true);
 const image = await request(`/s/${token}.svg?snapshot=${pin.id}`); expect(image.status).toBe(200);
 const embed = await request(`/embed/${token}`);
 expect(embed.status).toBe(200); expect(embed.headers.get('x-frame-options')).toBeNull();
 expect(embed.headers.get('content-security-policy')).toContain('frame-ancestors https:');
 const normal = await request(`/s/${token}`); expect(normal.headers.get('x-frame-options')).toBe('DENY');
 await setShare(harness.env, alice, row.id, false);
 const revoked = await request(`/s/${token}.svg?snapshot=${pin.id}`, { 'if-none-match': image.headers.get('etag')! });
 expect(revoked.status).toBe(404);
 const deniedEmbed = await request(`/embed/${token}`); expect(deniedEmbed.status).toBe(404); expect(deniedEmbed.headers.get('x-frame-options')).toBe('DENY');
});
it('requires same-origin requests for captures and accepts a conditional non-saving preview', async () => {
 const row = await createDiagram(harness.env, alice, 'u:alice', 'preview.dg', 'flow\nstep a "A"');
 const post = (path: string, origin: string, body: unknown) => worker.fetch(new Request(`http://localhost${path}`, { method:'POST', headers:{cookie, origin, 'content-type':'application/json'},body:JSON.stringify(body) }),harness.env);
 expect((await post(`/api/diagrams/${row.id}/snapshots`,'https://attacker.test',{})).status).toBe(403);
 expect((await post(`/api/diagrams/${row.id}/snapshots`,'http://localhost',{theme:'auto'})).status).toBe(400);
 expect((await post(`/api/diagrams/${row.id}/snapshots`,'http://localhost',{theme:'dark',public:'true'})).status).toBe(400);
 const preview = await post(`/api/v1/diagrams/${row.id}/preview-edit`,'http://localhost',{expectedRevision:row.revision,operations:[{op:'set_label',id:'a',label:'B'}]});
 expect(preview.status).toBe(200); expect(await preview.json()).toMatchObject({ok:true,saved:false});
});

it('keeps new publishing surfaces production-off unless explicitly enabled', async () => {
 const env = { ...harness.env, APP_URL: 'https://diagrams.test' };
 const row = await createDiagram(harness.env, alice, 'u:alice', 'flag.dg', 'flow');
 for (const path of [`/api/diagrams/${row.id}/viewer`, `/api/diagrams/${row.id}/viewer.svg`, '/embed/1234567890123456']) {
   expect((await worker.fetch(new Request(`https://diagrams.test${path}`, { headers: { cookie } }), env)).status).toBe(404);
 }
 const response = await worker.fetch(new Request('https://diagrams.test/api/me', { headers: { cookie } }), env);
 expect(await response.json()).toMatchObject({ v1: false });
});
