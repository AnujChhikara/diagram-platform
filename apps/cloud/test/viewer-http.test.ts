import { afterAll, beforeAll, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({
 themeSvgFor: vi.fn(async (_files: unknown, _entry: string, theme: string, source = false) => `<svg width="100" height="80"><text>${theme}</text>${source ? '<metadata id="dg-source"/>' : ''}</svg>`),
 viewerPng: vi.fn(async () => new Uint8Array([137,80,78,71])),
 renderRaster: vi.fn(async () => ({ bytes: new Uint8Array([137,80,78,71]), contentType: 'image/png' })),
}));
import worker from '../src/index.ts';
import { database, alice } from './helpers/database.ts';
import { createDiagram, setShare } from '../src/diagrams.ts';
import { sha256 } from '../src/crypto.ts';
import { captureSnapshot } from '../src/render-snapshots.ts';
import { renderRaster, themeSvgFor, viewerPng } from '../src/engine.ts';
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

it('caches shared PNG in R2 and returns 304 without rasterising on If-None-Match', async () => {
  const row = await createDiagram(harness.env, alice, 'u:alice', 'share-png.dg', 'flow\nstep a "A"');
  const token = (await setShare(harness.env, alice, row.id, true))!;
  vi.mocked(renderRaster).mockClear();

  // (a) First PNG request: renders and caches to R2
  const first = await request(`/s/${token}.png`);
  expect(first.status).toBe(200);
  expect(first.headers.get('content-type')).toBe('image/png');
  expect(first.headers.get('cache-control')).toContain('public');
  const etag = first.headers.get('etag')!;
  expect(etag).toMatch(/^"[\w-]{43}"$/);
  expect(renderRaster).toHaveBeenCalledTimes(1);

  // Check R2 object was stored
  const r2Png = await harness.env.BUCKET.get(`renders/${row.id}/latest-auto-source.png`);
  expect(r2Png).not.toBeNull();

  // Second PNG request for the same revision: served from R2, rasteriser NOT called again
  const second = await request(`/s/${token}.png`);
  expect(second.status).toBe(200);
  expect(second.headers.get('etag')).toBe(etag);
  expect(renderRaster).toHaveBeenCalledTimes(1);

  // (b) If-None-Match with current ETag returns 304 without rasterising
  const conditional = await request(`/s/${token}.png`, { 'if-none-match': etag });
  expect(conditional.status).toBe(304);
  expect(conditional.headers.get('etag')).toBe(etag);
  expect(await conditional.text()).toBe('');
  expect(renderRaster).toHaveBeenCalledTimes(1);

  // Deleting diagram cleans up the .png R2 object
  await (await import('../src/jobs.ts')).runJob(harness.env, { type: 'purge', prefix: `renders/${row.id}/` });
  expect((await harness.env.BUCKET.list({ prefix: `renders/${row.id}/` })).objects).toHaveLength(0);
});

it('honours If-None-Match with 304 without rasterising for snapshot PNG captures', async () => {
  const row = await createDiagram(harness.env, alice, 'u:alice', 'snapshot-png.dg', 'flow\nstep a "Snapshot"');
  const token = (await setShare(harness.env, alice, row.id, true))!;
  const pin = await captureSnapshot(harness.env, alice, row.id, 'light', true);
  vi.mocked(viewerPng).mockClear();

  const path = `/s/${token}.png?snapshot=${pin.id}`;
  const first = await request(path);
  expect(first.status).toBe(200);
  const etag = first.headers.get('etag')!;
  expect(etag).toMatch(/^"[\w-]{43}"$/);
  expect(viewerPng).toHaveBeenCalledTimes(1);

  // If-None-Match with current ETag returns 304 without rasterising
  const conditional = await request(path, { 'if-none-match': etag });
  expect(conditional.status).toBe(304);
  expect(conditional.headers.get('etag')).toBe(etag);
  expect(await conditional.text()).toBe('');
  expect(viewerPng).toHaveBeenCalledTimes(1);
});

it('serves authorized shared images from the edge cache and refuses revoked shares even when cached', async () => {
  const row = await createDiagram(harness.env, alice, 'u:alice', 'edge-share.dg', 'flow');
  const token = (await setShare(harness.env, alice, row.id, true))!;

  const cacheStore = new Map<string, Response>();
  const mockCache = {
    match: vi.fn(async (req: Request) => {
      const res = cacheStore.get(req.url);
      return res ? res.clone() : undefined;
    }),
    put: vi.fn(async (req: Request, res: Response) => {
      cacheStore.set(req.url, res.clone());
    }),
  };
  (globalThis as any).caches = { default: mockCache };

  try {
    // 1. Prime edge cache for both SVG and PNG
    const firstSvg = await request(`/s/${token}.svg`);
    expect(firstSvg.status).toBe(200);
    const svgEtag = firstSvg.headers.get('etag')!;
    expect(svgEtag).toMatch(/^"[\w-]{43}"$/);

    const firstPng = await request(`/s/${token}.png`);
    expect(firstPng.status).toBe(200);
    const pngEtag = firstPng.headers.get('etag')!;
    expect(pngEtag).toMatch(/^"[\w-]{43}"$/);

    expect(cacheStore.has(`http://localhost/s/${token}.svg`)).toBe(true);
    expect(cacheStore.has(`http://localhost/s/${token}.png`)).toBe(true);

    vi.mocked(themeSvgFor).mockClear();
    vi.mocked(renderRaster).mockClear();

    // 2. With sharing ON and primed edge cache:
    // GET /s/<token>.svg is served from cache (render path not called) and 304 on If-None-Match
    const cachedSvg = await request(`/s/${token}.svg`);
    expect(cachedSvg.status).toBe(200);
    expect(cachedSvg.headers.get('etag')).toBe(svgEtag);
    expect(themeSvgFor).not.toHaveBeenCalled();

    const conditionalSvg = await request(`/s/${token}.svg`, { 'if-none-match': svgEtag });
    expect(conditionalSvg.status).toBe(304);
    expect(conditionalSvg.headers.get('etag')).toBe(svgEtag);
    expect(themeSvgFor).not.toHaveBeenCalled();

    // GET /s/<token>.png is served from cache (raster path not called) and 304 on If-None-Match
    const cachedPng = await request(`/s/${token}.png`);
    expect(cachedPng.status).toBe(200);
    expect(cachedPng.headers.get('etag')).toBe(pngEtag);
    expect(renderRaster).not.toHaveBeenCalled();
    expect(themeSvgFor).not.toHaveBeenCalled();

    const conditionalPng = await request(`/s/${token}.png`, { 'if-none-match': pngEtag });
    expect(conditionalPng.status).toBe(304);
    expect(conditionalPng.headers.get('etag')).toBe(pngEtag);
    expect(renderRaster).not.toHaveBeenCalled();
    expect(themeSvgFor).not.toHaveBeenCalled();

    // 3. After sharing is turned OFF, the same URLs return 404 even though edge cache still holds an entry
    await setShare(harness.env, alice, row.id, false);

    expect(cacheStore.has(`http://localhost/s/${token}.svg`)).toBe(true);
    expect(cacheStore.has(`http://localhost/s/${token}.png`)).toBe(true);

    const revokedSvg = await request(`/s/${token}.svg`);
    expect(revokedSvg.status).toBe(404);

    const revokedConditionalSvg = await request(`/s/${token}.svg`, { 'if-none-match': svgEtag });
    expect(revokedConditionalSvg.status).toBe(404);

    const revokedPng = await request(`/s/${token}.png`);
    expect(revokedPng.status).toBe(404);

    const revokedConditionalPng = await request(`/s/${token}.png`, { 'if-none-match': pngEtag });
    expect(revokedConditionalPng.status).toBe(404);

    expect(themeSvgFor).not.toHaveBeenCalled();
    expect(renderRaster).not.toHaveBeenCalled();
  } finally {
    delete (globalThis as any).caches;
  }
});
