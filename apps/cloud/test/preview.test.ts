import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { compile, layout } from '@dg/core/portable';
import { database, alice, bob } from './helpers/database.ts';
import { accountSummary } from '../src/accounts.ts';
import { createDiagram, documentDiff, readCurrent, access, saveDiagram } from '../src/diagrams.ts';
import { previewChanges } from '../src/preview.ts';
vi.mock('@dg/core/portable', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dg/core/portable')>();
  return { ...actual, layout: vi.fn(actual.layout) };
});
let harness: Awaited<ReturnType<typeof database>>;
beforeAll(async () => { harness = await database(); });
afterAll(async () => harness?.close());
it('returns deterministic preview, diff and quality without storage or allowance mutations', async () => {
 const { env } = harness;
 const row = await createDiagram(env, alice, 'u:alice', 'view.dg', '# Keep this\nflow\nstep a "Before"');
 const original = await accountSummary(env, alice);
 const request = { expectedRevision: row.revision, operations: [{ op: 'set_label', id: 'a', label: 'After' }] };
 const first = await previewChanges(env, alice, row.id, request);
 const second = await previewChanges(env, alice, row.id, request);
 expect(first).toEqual(second); expect(first.ok).toBe(true);
 if (!first.ok) throw new Error('Expected a valid preview');
 expect(first.svg).not.toContain('dg-source'); expect(first.source).toContain('# Keep this');
 expect(first.diff?.nodes.changed).toEqual([{ id: 'a', type: 'step' }]);
 expect(first.qualityReport.target.width).toBe(624);
 expect((await accountSummary(env, alice)).usage).toEqual(original.usage);
 expect(await readCurrent(env, await access(env, alice, row.id, 'read'))).toContain('Before');
 expect((await env.BUCKET.list({ prefix: `renders/${row.id}/` })).objects).toHaveLength(0);
});
it('rejects stale reads and cross-account access before editing', async () => {
 const { env } = harness;
 const row = await createDiagram(env, alice, 'u:alice', 'stale.dg', 'flow\nstep a "A"');
 await saveDiagram(env, alice, row.id, 'flow\nstep a "New"', row.version, false, row.revision);
 const body = { expectedRevision: row.revision, operations: [{ op: 'remove', id: 'missing' }] };
 await expect(previewChanges(env, alice, row.id, body)).rejects.toMatchObject({ status: 409, code: 'REVISION_CONFLICT' });
 await expect(previewChanges(env, bob, row.id, body)).rejects.toMatchObject({ status: 404 });
});
it('reports invalid candidate diagnostics without saving and bounds operation lists', async () => {
 const { env } = harness;
 const row = await createDiagram(env, alice, 'u:alice', 'invalid.dg', 'flow');
 expect(await previewChanges(env, alice, row.id, { expectedRevision: row.revision, source: 'not-a-kind' })).toMatchObject({ ok: false, saved: false });
 await expect(previewChanges(env, alice, row.id, { expectedRevision: row.revision, operations: Array(101).fill({ op: 'remove', id: 'a' }) })).rejects.toMatchObject({ status: 400 });
});
it('detects field, chart and sequence changes as well as ordinary node/edge edits', () => {
 const diff = (a: string, b: string) => documentDiff(compile({ 'x.dg': a }, 'x.dg').doc, compile({ 'x.dg': b }, 'x.dg').doc);
 expect(diff('sequence\na -> b: Before','sequence\na -> b: After').changedSections).toContain('steps');
 expect(diff('chart\nplot bar\ncategories ["A"]\nseries x [1]','chart\nplot bar\ncategories ["A"]\nseries x [2]').changedSections).toContain('chart');
 expect(diff('er\ntable a {\n id int\n}','er\ntable a {\n id text\n}').nodes.changed).toHaveLength(1);
});
it('bounds imported declarations before layout, including ones the view does not show', async () => {
  const { env } = harness;
  const names = (count: number) => Array.from({ length: count }, (_, index) => `n${index}`);
  const model = (count: number) => `model Large\n${names(count).map((name) => `service ${name} "${name}"`).join('\n')}\n`;
  const view = (shown: number) => `architecture "View"\nuse ./bulk-model.dg\nshow ${names(shown).join(', ')}\n`;
  await createDiagram(env, alice, 'u:alice', 'bulk-model.dg', model(501));
  const row = await createDiagram(env, alice, 'u:alice', 'bulk-view.dg', view(3));
  const request = { expectedRevision: row.revision, source: view(3) };
  vi.mocked(layout).mockClear();
  await expect(previewChanges(env, alice, row.id, request)).rejects.toMatchObject({ status: 413 });
  await expect(previewChanges(env, alice, row.id, request)).rejects.toThrow(/500 declared nodes/);
  expect(vi.mocked(layout)).not.toHaveBeenCalled();
});
it('still previews an exact 500-declaration import bundle', async () => {
  const { env } = harness;
  const names = Array.from({ length: 500 }, (_, index) => `m${index}`);
  await createDiagram(env, alice, 'u:alice', 'exact-model.dg', `model Exact\n${names.map((name) => `service ${name} "${name}"`).join('\n')}\n`);
  const source = `architecture "Exact view"\nuse ./exact-model.dg\nshow ${names.join(', ')}\n`;
  const row = await createDiagram(env, alice, 'u:alice', 'exact-view.dg', source);
  vi.mocked(layout).mockClear();
  const result = await previewChanges(env, alice, row.id, { expectedRevision: row.revision, source });
  expect(result).toMatchObject({ ok: true, saved: false });
  expect(vi.mocked(layout)).toHaveBeenCalledTimes(1);
});
