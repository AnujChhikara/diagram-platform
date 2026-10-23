import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { sharedInfo, copyShared } from '../src/share.ts';
import { database, alice, bob } from './helpers/database.ts';
import { access, createDiagram, saveDiagram, renameDiagram, setShare, sourceRevision } from '../src/diagrams.ts';
import { captureSnapshot, dependencyFiles, latestRender, privateSnapshot, publicSnapshot, deleteSnapshot } from '../src/render-snapshots.ts';
let harness: Awaited<ReturnType<typeof database>>;
beforeAll(async () => { harness = await database(); });
afterAll(async () => harness?.close());
beforeEach(async () => { await harness.env.DB.batch([harness.env.DB.prepare('DELETE FROM diagrams'), harness.env.DB.prepare('DELETE FROM account_daily_usage')]); });
it('freezes the reachable model and exact SVG while latest changes after dependency edits', async () => {
 const { env } = harness;
 const model = await createDiagram(env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
 const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'architecture\nuse ./model.dg\nshow api');
 const row = await access(env, alice, view.id, 'read');
 const first = await latestRender(env, row, 'light', false);
 const pin = await captureSnapshot(env, alice, view.id, 'light');
 await saveDiagram(env, alice, model.id, 'model\nservice api "New"', model.version, true, model.revision);
 const next = await latestRender(env, row, 'light', false);
 expect(next.id).not.toBe(first.id); expect(next.svg).toContain('New');
 const frozen = await privateSnapshot(env, alice, view.id, pin.id);
 expect(frozen.svg).toContain('Old'); expect(frozen.svg).not.toContain('New');
 expect(frozen.files['model.dg']).toContain('Old'); expect(frozen.svg).not.toContain('dg-source');
});
it('does not read broken unrelated source objects and does not include them in snapshots', async () => {
 const { env } = harness;
 const unrelated = await createDiagram(env, alice, 'u:alice', 'unrelated.dg', 'flow');
 await env.BUCKET.delete(unrelated.revision);
 const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow\nstep x "X"');
 const files = await dependencyFiles(env, await access(env, alice, view.id, 'read'));
 expect(Object.keys(files)).toEqual(['view.dg']);
});
it('checks ACL and requires an explicitly public capture; revocation and token rotation block frozen reads', async () => {
 const { env } = harness;
 const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
 const pin = await captureSnapshot(env, alice, view.id, 'light');
 await expect(privateSnapshot(env, bob, view.id, pin.id)).rejects.toMatchObject({ status: 404 });
 await expect(captureSnapshot(env, bob, view.id, 'light')).rejects.toMatchObject({ status: 404 });
 const token = (await setShare(env, alice, view.id, true))!;
 await expect(publicSnapshot(env, token, pin.id)).rejects.toMatchObject({ status: 404 });
 const published = await captureSnapshot(env, alice, view.id, 'light', true);
 expect((await publicSnapshot(env, token, published.id)).id).toBe(published.id);
 await setShare(env, alice, view.id, false);
 await expect(publicSnapshot(env, token, published.id)).rejects.toMatchObject({ status: 404 });
 const newToken = (await setShare(env, alice, view.id, true))!;
 await expect(publicSnapshot(env, newToken, published.id)).rejects.toMatchObject({ status: 404 });
});
it('retains a capture across coalesced history and can revoke it separately', async () => {
 const { env } = harness;
 const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow "One"');
 const second = await saveDiagram(env, alice, view.id, 'flow "Two"', 1, false, view.revision);
 const pin = await captureSnapshot(env, alice, view.id, 'light');
 const third = await saveDiagram(env, alice, view.id, 'flow "Three"', second.version, false, second.revision);
 expect(third.version).toBe(second.version);
 expect((await privateSnapshot(env, alice, view.id, pin.id)).svg).toContain('Two');
 await deleteSnapshot(env, alice, view.id, pin.id);
 await expect(privateSnapshot(env, alice, view.id, pin.id)).rejects.toMatchObject({ status: 404 });
 const recaptured = await captureSnapshot(env, alice, view.id, 'light');
 expect((await privateSnapshot(env, alice, view.id, recaptured.id)).svg).toContain('Three');
});
it('bounds bundles at 64 reachable files', async () => {
 const { env } = harness;
 await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams=1000 WHERE id='free'").run();
 const count = 65;
 for (let index = 0; index < count; index++) await createDiagram(env, alice, 'u:alice', `m${index}.dg`, `model\n${index + 1 < count ? `use ./m${index + 1}.dg` : ''}`);
 const row = await env.DB.prepare("SELECT * FROM diagrams WHERE name='m0.dg'").first<any>();
 await expect(dependencyFiles(env, row)).rejects.toMatchObject({ status: 413 });
});
it('deduplicates identical captures without duplicate object ownership', async () => {
 const { env } = harness;
 const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
 const pins = await Promise.all([captureSnapshot(env, alice, view.id, 'light'), captureSnapshot(env, alice, view.id, 'light')]);
 expect(pins[0]!.id).toBe(pins[1]!.id);
 expect((await privateSnapshot(env, alice, view.id, pins[0]!.id)).svg).toBeTruthy();
 const rows = await env.DB.prepare('SELECT * FROM render_snapshots WHERE diagram_id=?').bind(view.id).all();
 expect(rows.results).toHaveLength(1);
 const objects = await env.BUCKET.list({ prefix: `renders/${view.id}/snapshots/` });
 expect(objects.objects).toHaveLength(1);
});
it('enforces the frozen-capture count atomically during concurrent captures', async () => {
 const { env }=harness;
 const row=await createDiagram(env,alice,'u:alice','cap.dg','flow');
 await env.DB.prepare(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<49)
 INSERT INTO render_snapshots(id,diagram_id,space,revision,dependency_digest,renderer_version,theme,storage_key,size,created_at)
 SELECT 'seed-'||x,?,'u:alice','revision','digest','1','light','unused-'||x,1,0 FROM n`).bind(row.id).run();
 const results=await Promise.allSettled([captureSnapshot(env,alice,row.id,'light'),captureSnapshot(env,alice,row.id,'dark')]);
 expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1);
 expect(results.find(result=>result.status==='rejected')).toMatchObject({reason:{status:409}});
});

it('copies frozen dependencies after live edits and opens the current editor name after a rename', async () => {
 const { env } = harness;
 const model=await createDiagram(env,alice,'u:alice','copy-model.dg','model\nservice api "Old API"');
 const view=await createDiagram(env,alice,'u:alice','copy-view.dg','architecture\nuse ./copy-model.dg\nshow api');
 const token=(await setShare(env,alice,view.id,true))!;
 const frozen=await captureSnapshot(env,alice,view.id,'light',true);
 await saveDiagram(env,alice,model.id,'model\nservice api "New API"',model.version,true,model.revision);
 await renameDiagram(env,alice,view.id,'renamed-view.dg');
 expect(await sharedInfo(env,token,alice,frozen.id)).toMatchObject({name:'copy-view.dg',currentName:'renamed-view.dg'});
 expect((await sharedInfo(env,token,undefined,frozen.id)).currentName).toBeUndefined();
 const copy=await copyShared(env,token,bob,frozen.id);
 expect(copy.name).toBe('copy-view.dg');
 const row=await env.DB.prepare("SELECT * FROM diagrams WHERE space='u:bob' AND name='copy-model.dg'").first<any>();
 expect(await (await env.BUCKET.get(row.source_key))!.text()).toContain('Old API');
});
