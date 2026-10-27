import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { access, createDiagram, sourceRevision } from '../src/diagrams.ts';
import { storeClientScene } from '../src/client-render.ts';
import { themeSvgFor } from '../src/engine.ts';
import { latestRender, captureSnapshot, privateSnapshot } from '../src/render-snapshots.ts';
import { workspaceStamp } from '../src/render-cache.ts';
import { database, alice } from './helpers/database.ts';

let harness: Awaited<ReturnType<typeof database>>;
beforeAll(async () => { harness = await database(); });
afterAll(async () => harness?.close());
beforeEach(async () => {
 await harness.env.DB.batch([harness.env.DB.prepare('DELETE FROM diagrams'), harness.env.DB.prepare('DELETE FROM account_daily_usage')]);
 const objects = await harness.env.BUCKET.list();
 await Promise.all(objects.objects.map((object) => harness.env.BUCKET.delete(object.key)));
});

const bigSource = 'flow\n' + Array.from({ length: 100 }, (_, i) => `step n${i} "Node ${i}"`).join('\n');
const scene = { width: 123, height: 87, items: [] as any[] };

it('renders a 100-node diagram from a saved client scene on cache miss without Worker ELK', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'big.dg', bigSource);
 const row = await access(env, alice, diagram.id, 'read');
 await storeClientScene(env, alice, diagram.id, diagram.revision, scene);
 const beforeCalls = vi.mocked(themeSvgFor).mock.calls.length;
 const rendered = await latestRender(env, row, 'light', true);
 expect(vi.mocked(themeSvgFor).mock.calls.length).toBe(beforeCalls);
 expect(rendered.svg).toContain('width="123"');
 expect(rendered.svg).toContain('height="87"');

 const pin = await captureSnapshot(env, alice, diagram.id, 'light');
 const frozen = await privateSnapshot(env, alice, diagram.id, pin.id);
 expect(frozen.svg).toContain('width="123"');
});

it('returns an explicit 409 when only a stale client scene stamp is available', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'big.dg', bigSource);
 const row = await access(env, alice, diagram.id, 'read');
 await storeClientScene(env, alice, diagram.id, diagram.revision, scene);
 await createDiagram(env, alice, 'u:alice', 'other.dg', 'flow');
 await expect(latestRender(env, row, 'light', false)).rejects.toMatchObject({
  status: 409,
  message: 'Render this diagram in the editor and save its preview before viewing it from the cloud.',
 });
});

it('still falls back to the server renderer for small old sources', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'small.dg', 'flow\nstep x "X"');
 const row = await access(env, alice, diagram.id, 'read');
 const beforeCalls = vi.mocked(themeSvgFor).mock.calls.length;
 const rendered = await latestRender(env, row, 'light', false);
 expect(vi.mocked(themeSvgFor).mock.calls.length).toBeGreaterThan(beforeCalls);
 expect(rendered.svg).toBeTruthy();
});

it('returns a freshly uploaded client scene instead of a stale cached render', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'big.dg', bigSource);
 const row = await access(env, alice, diagram.id, 'read');
 const sceneA = { width: 123, height: 87, items: [] as any[] };
 const sceneB = { width: 456, height: 99, items: [] as any[] };
 await storeClientScene(env, alice, diagram.id, diagram.revision, sceneA);
 const beforeCalls = vi.mocked(themeSvgFor).mock.calls.length;
 const first = await latestRender(env, row, 'light', true);
 expect(first.svg).toContain('width="123"');
 await storeClientScene(env, alice, diagram.id, diagram.revision, sceneB);
 const second = await latestRender(env, row, 'light', true);
 expect(second.svg).toContain('width="456"');
 expect(second.svg).not.toContain('width="123"');
 expect(vi.mocked(themeSvgFor).mock.calls.length).toBe(beforeCalls);
});

it('does not serve a stale cached response when client scene HEAD fails', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'small.dg', 'flow\nstep x "X"');
 const row = await access(env, alice, diagram.id, 'read');
 const first = await latestRender(env, row, 'light', false);
 expect(first.svg).not.toContain('width="123"');
 const scene = { width: 123, height: 87, items: [] as any[] };
 await storeClientScene(env, alice, diagram.id, diagram.revision, scene);
 const second = await latestRender(env, row, 'light', false);
 expect(second.svg).toContain('width="123"');
 const originalBucket = env.BUCKET;
 let headCalls = 0;
 const proxy = new Proxy(originalBucket, {
  get(target, prop) {
   if (prop === 'head') {
    return async (...args: any[]) => {
     if (headCalls++ === 0) throw new Error('boom');
     return originalBucket.head(...args as any);
    };
   }
   const v = (target as any)[prop];
   return typeof v === 'function' ? v.bind(target) : v;
  },
 });
 (env as any).BUCKET = proxy;
 try {
  await expect(latestRender(env, row, 'light', false)).rejects.toThrow('boom');
 } finally {
  (env as any).BUCKET = originalBucket;
 }
});

it('falls back to get for scene metadata when BUCKET has no head method', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'big.dg', bigSource);
 const row = await access(env, alice, diagram.id, 'read');
 await storeClientScene(env, alice, diagram.id, diagram.revision, scene);
 const originalBucket = env.BUCKET;
 let getCalls = 0;
 const noHeadBucket = {
  get: async (...args: any[]) => {
   getCalls++;
   return (originalBucket as any).get(...args);
  },
  put: originalBucket.put.bind(originalBucket),
  delete: originalBucket.delete.bind(originalBucket),
 };
 (env as any).BUCKET = noHeadBucket;
 try {
  const rendered = await latestRender(env, row, 'light', true);
  expect(rendered.svg).toContain('width="123"');
  expect(getCalls).toBeGreaterThan(0);
 } finally {
  (env as any).BUCKET = originalBucket;
 }
});