import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { access, createDiagram, saveDiagram, sourceRevision } from '../src/diagrams.ts';
import { storeClientScene } from '../src/client-render.ts';
import { themeSvgFor } from '../src/engine.ts';
import { latestRender, captureSnapshot, privateSnapshot } from '../src/render-snapshots.ts';
import { database, alice } from './helpers/database.ts';
import { compile, layout } from '@dg/core/portable';

let harness: Awaited<ReturnType<typeof database>>;
beforeAll(async () => { harness = await database(); });
afterAll(async () => harness?.close());
beforeEach(async () => {
  await harness.env.DB.batch([harness.env.DB.prepare('DELETE FROM diagrams'), harness.env.DB.prepare('DELETE FROM account_daily_usage')]);
  const objects = await harness.env.BUCKET.list();
  await Promise.all(objects.objects.map((object) => harness.env.BUCKET.delete(object.key)));
});

function makeSource() {
  const lines = ['flow'];
  for (let i = 0; i < 100; i++) lines.push(`step n${i} "Node ${i}"`);
  for (let i = 0; i < 99; i++) lines.push(`n${i} -> n${i + 1}`);
  for (let i = 0; i < 21; i++) lines.push(`n${i} -> n${i + 2}`);
  return lines.join('\n');
}

async function makeScene(source: string) {
  const compiled = compile({ 'big.dg': source }, 'big.dg');
  return layout(compiled);
}

const bigSource = makeSource();

it('renders a 100-node 120-edge diagram from a saved client scene without server ELK', async () => {
  const { env } = harness;
  const diagram = await createDiagram(env, alice, 'u:alice', 'big.dg', bigSource);
  const row = await access(env, alice, diagram.id, 'read');
  const scene = await makeScene(bigSource);
  await storeClientScene(env, alice, diagram.id, diagram.revision, scene);
  const beforeCalls = vi.mocked(themeSvgFor).mock.calls.length;
  const rendered = await latestRender(env, row, 'light', true);
  expect(vi.mocked(themeSvgFor).mock.calls.length).toBe(beforeCalls);
  expect(rendered.svg).toContain(`width="${scene.width}"`);
  expect(rendered.svg).toContain(`height="${scene.height}"`);

  const pin = await captureSnapshot(env, alice, diagram.id, 'light');
  const frozen = await privateSnapshot(env, alice, diagram.id, pin.id);
  expect(frozen.svg).toContain(`width="${scene.width}"`);
});

it('rejects a stale scene after a save/version change until a new scene is uploaded', async () => {
  const { env } = harness;
  const diagram = await createDiagram(env, alice, 'u:alice', 'big.dg', bigSource);
  const row = await access(env, alice, diagram.id, 'read');
  const scene = await makeScene(bigSource);
  await storeClientScene(env, alice, diagram.id, diagram.revision, scene);

  const newSource = bigSource + '\n# changed';
  const saved = await saveDiagram(env, alice, diagram.id, newSource, diagram.version, false, diagram.revision);
  const updatedRow = await access(env, alice, diagram.id, 'read');
  await expect(latestRender(env, updatedRow, 'light', false)).rejects.toMatchObject({
    status: 409,
    message: 'Render this diagram in the editor and save its preview before viewing it from the cloud.',
  });

  const newScene = await makeScene(newSource);
  await storeClientScene(env, alice, diagram.id, saved.revision, newScene);
  const rendered = await latestRender(env, updatedRow, 'light', false);
  expect(rendered.svg).toContain(`width="${newScene.width}"`);
});