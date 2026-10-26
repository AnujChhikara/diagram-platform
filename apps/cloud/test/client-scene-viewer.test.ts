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