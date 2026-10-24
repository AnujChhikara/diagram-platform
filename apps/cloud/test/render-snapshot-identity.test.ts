import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { database, alice } from './helpers/database.ts';
import { access, createDiagram, saveDiagram, renameDiagram, setShare, sourceRevision, deleteDiagram } from '../src/diagrams.ts';
import { captureSnapshot, dependencyFiles, dependencyBundle, latestRender, privateSnapshot, publicSnapshot, deleteSnapshot as deleteSnap, readSnapshotIdentity, listSnapshots } from '../src/render-snapshots.ts';
import { sha256 } from '../src/crypto.ts';

let harness: Awaited<ReturnType<typeof database>>;
beforeAll(async () => { harness = await database(); });
afterAll(async () => harness?.close());
beforeEach(async () => { await harness.env.DB.batch([harness.env.DB.prepare('DELETE FROM diagrams'), harness.env.DB.prepare('DELETE FROM render_snapshots'), harness.env.DB.prepare('DELETE FROM account_daily_usage')]); });

it('captures reachable dependency identities with actual ids and hashes', async () => {
  const { env } = harness;
  const model = await createDiagram(env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
  const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'architecture\nuse ./model.dg\nshow api');
  await createDiagram(env, alice, 'u:alice', 'unrelated.dg', 'flow');
  const row = await access(env, alice, view.id, 'read');
  const bundle = await dependencyBundle(env, row);
  expect(Object.keys(bundle.files).sort()).toEqual(['model.dg', 'view.dg']);
  expect(bundle.identity).not.toBeNull();
  const viewEntry = bundle.identity!.entries.find((entry) => entry.path === 'view.dg')!;
  const modelEntry = bundle.identity!.entries.find((entry) => entry.path === 'model.dg')!;
  expect(viewEntry.diagramId).toBe(view.id);
  expect(modelEntry.diagramId).toBe(model.id);
  expect(viewEntry.sourceDigest).toBe(await sha256('architecture\nuse ./model.dg\nshow api'));
  expect(modelEntry.sourceDigest).toBe(await sha256('model\nservice api "Old"'));
  expect(modelEntry.originalSpace).toBe('u:alice');
  expect(bundle.identity!.entryPath).toBe('view.dg');
  expect(bundle.identity!.entries.some((entry) => entry.path === 'unrelated.dg')).toBe(false);
});

it('captures identical snapshots with the same id and nonnull identity', async () => {
  const { env } = harness;
  await createDiagram(env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
  const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'architecture\nuse ./model.dg\nshow api');
  const pins = await Promise.all([captureSnapshot(env, alice, view.id, 'light'), captureSnapshot(env, alice, view.id, 'light')]);
  expect(pins[0]!.id).toBe(pins[1]!.id);
  const identity = await readSnapshotIdentity(env, view.id, pins[0]!.id);
  expect(identity).not.toBeNull();
  expect(identity!.persisted).toBe(true);
});

it('creates a new proof when a dependency changes', async () => {
  const { env } = harness;
  const model = await createDiagram(env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
  const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'architecture\nuse ./model.dg\nshow api');
  const first = await captureSnapshot(env, alice, view.id, 'light');
  await saveDiagram(env, alice, model.id, 'model\nservice api "New"', model.version, true, model.revision);
  const second = await captureSnapshot(env, alice, view.id, 'light');
  expect(second.id).not.toBe(first.id);
  const firstIdentity = await readSnapshotIdentity(env, view.id, first.id);
  const secondIdentity = await readSnapshotIdentity(env, view.id, second.id);
  expect(firstIdentity!.entries.find((e) => e.path === 'model.dg')!.sourceDigest).not.toBe(secondIdentity!.entries.find((e) => e.path === 'model.dg')!.sourceDigest);
});

it('delete and replace with same path and content creates a new capture id and retains old proof', async () => {
  const { env } = harness;
  const model = await createDiagram(env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
  const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'architecture\nuse ./model.dg\nshow api');
  const first = await captureSnapshot(env, alice, view.id, 'light');
  const firstIdentity = await readSnapshotIdentity(env, view.id, first.id)!;
  const oldModelId = firstIdentity.entries.find((e) => e.path === 'model.dg')!.diagramId;
  (env as any).JOBS.sendBatch = async () => {};
  await deleteDiagram(env, alice, model.id);
  const replacement = await createDiagram(env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
  const second = await captureSnapshot(env, alice, view.id, 'light');
  expect(second.id).not.toBe(first.id);
  const secondIdentity = await readSnapshotIdentity(env, view.id, second.id)!;
  const newModelId = secondIdentity.entries.find((e) => e.path === 'model.dg')!.diagramId;
  expect(newModelId).not.toBe(oldModelId);
  expect(newModelId).toBe(replacement.id);
  expect(oldModelId).toBe(model.id);
});

it('keeps original space stable across rename and move', async () => {
  const { env } = harness;
  await createDiagram(env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
  const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'architecture\nuse ./model.dg\nshow api');
  const pin = await captureSnapshot(env, alice, view.id, 'light');
  const identity = await readSnapshotIdentity(env, view.id, pin.id)!;
  expect(identity.entries.every((entry) => entry.originalSpace === 'u:alice')).toBe(true);
  await renameDiagram(env, alice, view.id, 'renamed-view.dg');
  const row = await access(env, alice, view.id, 'read');
  const bundle = await dependencyBundle(env, row);
  expect(bundle.identity!.entries.every((entry) => entry.originalSpace === 'u:alice')).toBe(true);
});

it('returns null identity for legacy null manifest but snapshot stays readable', async () => {
  const { env } = harness;
  const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
  const pin = await captureSnapshot(env, alice, view.id, 'light');
  await env.DB.prepare('UPDATE render_snapshots SET dependency_manifest = NULL WHERE id = ?').bind(pin.id).run();
  const snapshot = await privateSnapshot(env, alice, view.id, pin.id);
  expect(snapshot.id).toBe(pin.id);
  expect(await readSnapshotIdentity(env, view.id, pin.id)).toBeNull();
});

it('returns only the original snapshot fields', async () => {
  const { env } = harness;
  const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
  const pin = await captureSnapshot(env, alice, view.id, 'light');
  const snapshot = await privateSnapshot(env, alice, view.id, pin.id);
  expect(Object.keys(snapshot)).toEqual(['id', 'entry', 'files', 'svg', 'theme', 'createdAt']);
  const listed = await listSnapshots(env, alice, view.id);
  expect(Object.keys(listed[0])).toEqual(['id', 'revision', 'theme', 'createdAt']);
});

it('treats malformed or context-mismatched identity as unknown', async () => {
  const { env } = harness;
  const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
  const pin = await captureSnapshot(env, alice, view.id, 'light');
  await env.DB.prepare('UPDATE render_snapshots SET dependency_manifest = ? WHERE id = ?').bind('{bad json', pin.id).run();
  expect(await readSnapshotIdentity(env, view.id, pin.id)).toBeNull();
  const snapshot = await privateSnapshot(env, alice, view.id, pin.id);
  expect(snapshot.id).toBe(pin.id);

  await deleteSnap(env, alice, view.id, pin.id);
  const validPin = await captureSnapshot(env, alice, view.id, 'light');
  const manifest = (await env.DB.prepare('SELECT dependency_manifest FROM render_snapshots WHERE id = ?').bind(validPin.id).first<{ dependency_manifest: string }>())!.dependency_manifest;
  const parsed = JSON.parse(manifest);
  parsed.entries[0].diagramId = 'wrong-id';
  await env.DB.prepare('UPDATE render_snapshots SET dependency_manifest = ? WHERE id = ?').bind(JSON.stringify(parsed), validPin.id).run();
  expect(await readSnapshotIdentity(env, view.id, validPin.id)).toBeNull();
});

it('returns null identity for override bundles', async () => {
  const { env } = harness;
  const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
  const row = await access(env, alice, view.id, 'read');
  const bundle = await dependencyBundle(env, row, { 'view.dg': 'flow "changed"' });
  expect(bundle.files['view.dg']).toBe('flow "changed"');
  expect(bundle.identity).toBeNull();
});

it('returns 409 and cleans up orphan when dependency changes during capture', async () => {
  const { env } = harness;
  const model = await createDiagram(env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
  const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'architecture\nuse ./model.dg\nshow api');
  let triggered = false;
  const originalBucket = env.BUCKET;
  const bucketProxy = new Proxy(originalBucket, {
    get(target: any, prop: string) {
      if (prop === 'put') {
        return async (key: any, value: any, options: any) => {
          if (!triggered && String(key).includes('/snapshots/')) {
            triggered = true;
            await saveDiagram(env, alice, model.id, 'model\nservice api "Changed"', model.version, true, model.revision);
          }
          return target.put(key, value, options);
        };
      }
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    }
  });
  env.BUCKET = bucketProxy as any;
  await expect(captureSnapshot(env, alice, view.id, 'light')).rejects.toMatchObject({ status: 409 });
  env.BUCKET = originalBucket;
  const objects = await env.BUCKET.list({ prefix: `renders/${view.id}/snapshots/` });
  expect(objects.objects).toHaveLength(0);
});
