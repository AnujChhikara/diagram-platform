import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { database, alice, bob } from './helpers/database.ts';
import type { User } from '../src/env.ts';
import { createDiagram } from '../src/diagrams.ts';
import { captureSnapshot, deleteSnapshot } from '../src/render-snapshots.ts';
import { createTeam } from '../src/teams.ts';
import { teamSpace } from '../src/spaces.ts';
import { createPublicationDraft, deletePublicationDraft, listPublicationDrafts, readPublicationDraft } from '../src/publications.ts';
let harness: Awaited<ReturnType<typeof database>>;
const carol: User = { id: 'carol', email: 'carol@example.test', name: 'Carol', avatarUrl: null };
beforeAll(async () => {
 harness = await database({ teamAccess: true });
 await harness.env.DB.prepare('INSERT INTO users VALUES (?,?,?,?,NULL,0,0)').bind(carol.id, carol.id, carol.email, carol.name).run();
 await harness.env.DB.prepare('INSERT OR REPLACE INTO account_plan_assignments (user_id, plan_id) VALUES (?, ?)').bind(carol.id, 'contact').run();
});
afterAll(async () => harness?.close());
beforeEach(async () => {
 await harness.env.DB.batch([
  harness.env.DB.prepare('DELETE FROM diagrams'),
  harness.env.DB.prepare('DELETE FROM teams'),
  harness.env.DB.prepare('DELETE FROM team_members'),
  harness.env.DB.prepare('DELETE FROM account_daily_usage'),
 ]);
});
async function status(promise: Promise<unknown>): Promise<number | 'ok'> {
 try { await promise; return 'ok'; } catch (error) { return (error as { status: number }).status; }
}
async function rows(sql: string, ...values: unknown[]) {
 return (await harness.env.DB.prepare(sql).bind(...values).all()).results;
}

it('rejects invalid input at runtime, including untrusted workspace and actor fields', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'flow.dg', 'flow');
 const valid = { destinationType: 'website', label: 'Homepage', revisionPolicy: 'latest' };
 const bad: unknown[] = [
  null, [], 'website',
  { ...valid, destinationType: 'dropbox' },
  { ...valid, destinationType: undefined },
  { ...valid, label: '' },
  { ...valid, label: '   ' },
  { ...valid, label: 'x'.repeat(101) },
  { ...valid, label: 'bad\u0000label' },
  { ...valid, label: 'bad\nlabel' },
  { ...valid, label: '<b>bold</b>' },
  { ...valid, label: 42 },
  { ...valid, revisionPolicy: 'current' },
  { ...valid, revisionPolicy: 'pinned' },
  { ...valid, snapshotId: 'a'.repeat(43) },
  { ...valid, revisionPolicy: 'pinned', snapshotId: 'not-a-snapshot' },
  { ...valid, space: 'u:bob' },
  { ...valid, workspace: 'u:bob' },
  { ...valid, actor: 'bob' },
  { ...valid, userId: 'bob' },
  { ...valid, url: 'https://example.test/page' },
  { ...valid, idempotencyKey: '' },
  { ...valid, idempotencyKey: 'k'.repeat(129) },
  { ...valid, idempotencyKey: 7 },
 ];
 for (const input of bad) {
  expect(await status(createPublicationDraft(env, alice, diagram.id, input))).toBe(400);
 }
 expect(await rows('SELECT id FROM publication_drafts')).toEqual([]);
});

it('keeps personal workspaces isolated and returns 404 for cross-account probes', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'flow.dg', 'flow');
 const draft = await createPublicationDraft(env, alice, diagram.id, { destinationType: 'github', label: 'Repo docs', revisionPolicy: 'latest' });
 expect(await status(createPublicationDraft(env, bob, diagram.id, { destinationType: 'github', label: 'Mine', revisionPolicy: 'latest' }))).toBe(404);
 expect(await status(listPublicationDrafts(env, bob, diagram.id))).toBe(404);
 expect(await status(readPublicationDraft(env, bob, draft.id))).toBe(404);
 expect(await status(deletePublicationDraft(env, bob, draft.id))).toBe(404);
 expect(await rows('SELECT id FROM publication_drafts')).toHaveLength(1);
 expect(await status(readPublicationDraft(env, alice, draft.id))).toBe('ok');
});

it('applies owner, editor and viewer roles and revokes team access immediately', async () => {
 const { env } = harness;
 const team = await createTeam(env, alice, 'Docs');
 await env.DB.batch([
  env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(team.id, carol.id),
  env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'viewer', 0)").bind(team.id, bob.id),
 ]);
 const diagram = await createDiagram(env, alice, teamSpace(team.id), 'shared.dg', 'flow');
 const input = { destinationType: 'confluence', label: 'Architecture', revisionPolicy: 'latest' } as const;
 const owned = await createPublicationDraft(env, alice, diagram.id, input);
 expect(owned.space).toBe(teamSpace(team.id));
 expect(owned.actor).toBe(alice.id);
 const edited = await createPublicationDraft(env, carol, diagram.id, { ...input, label: 'Editor draft' });
 expect(edited.actor).toBe(carol.id);
 expect(await status(createPublicationDraft(env, bob, diagram.id, { ...input, label: 'Viewer draft' }))).toBe(403);
 expect(await status(deletePublicationDraft(env, bob, owned.id))).toBe(403);
 expect(await status(deletePublicationDraft(env, carol, owned.id))).toBe('ok');
 expect((await listPublicationDrafts(env, bob, diagram.id)).map((draft) => draft.id)).toEqual([edited.id]);
 expect(await status(readPublicationDraft(env, bob, edited.id))).toBe('ok');

 await env.DB.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').bind(team.id, bob.id).run();
 expect(await status(listPublicationDrafts(env, bob, diagram.id))).toBe(404);
 expect(await status(readPublicationDraft(env, bob, edited.id))).toBe(404);
 expect(await status(createPublicationDraft(env, bob, diagram.id, input))).toBe(404);
 await env.DB.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').bind(team.id, carol.id).run();
 expect(await status(createPublicationDraft(env, carol, diagram.id, input))).toBe(404);
 expect(await status(deletePublicationDraft(env, carol, edited.id))).toBe(404);
});

it('requires a pinned snapshot from the same diagram and reports deleted snapshots as unavailable', async () => {
 const { env } = harness;
 const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow\nstep x "X"');
 const other = await createDiagram(env, alice, 'u:alice', 'other.dg', 'flow\nstep y "Y"');
 const pin = await captureSnapshot(env, alice, view.id, 'light');
 const foreign = await captureSnapshot(env, alice, other.id, 'light');
 const pinned = { destinationType: 'notion', label: 'Frozen view', revisionPolicy: 'pinned', snapshotId: pin.id } as const;
 expect(await status(createPublicationDraft(env, alice, view.id, { ...pinned, snapshotId: foreign.id }))).toBe(404);
 expect(await status(createPublicationDraft(env, alice, view.id, { ...pinned, snapshotId: 'a'.repeat(43) }))).toBe(404);
 const draft = await createPublicationDraft(env, alice, view.id, pinned);
 expect(draft).toMatchObject({ diagramId: view.id, revisionPolicy: 'pinned', snapshotId: pin.id, status: 'draft', published: false });

 await deleteSnapshot(env, alice, view.id, pin.id);
 const after = await readPublicationDraft(env, alice, draft.id);
 expect(after).toMatchObject({ revisionPolicy: 'pinned', snapshotId: pin.id, status: 'unavailable' });
 expect(after.snapshotId).not.toBeNull();
 const listed = await listPublicationDrafts(env, alice, view.id);
 expect(listed[0]).toMatchObject({ status: 'unavailable', revisionPolicy: 'pinned' });
});

it('makes concurrent duplicate keys return one draft and conflicts for changed payloads', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'flow.dg', 'flow');
 const input = { destinationType: 'google-docs', label: 'Same', revisionPolicy: 'latest', idempotencyKey: 'retry-key-1' } as const;
 const same = await Promise.all(Array.from({ length: 5 }, () => createPublicationDraft(env, alice, diagram.id, input)));
 expect(new Set(same.map((draft) => draft.id)).size).toBe(1);
 expect(await rows('SELECT id FROM publication_drafts WHERE diagram_id = ?', diagram.id)).toHaveLength(1);
 const retry = await createPublicationDraft(env, alice, diagram.id, input);
 expect(retry.id).toBe(same[0]!.id);
 expect(JSON.stringify(await rows('SELECT * FROM publication_drafts'))).not.toContain('retry-key-1');

 expect(await status(createPublicationDraft(env, alice, diagram.id, { ...input, label: 'Changed' }))).toBe(409);
 const racing = await Promise.allSettled([
  createPublicationDraft(env, alice, diagram.id, { ...input, idempotencyKey: 'race-key', label: 'First' }),
  createPublicationDraft(env, alice, diagram.id, { ...input, idempotencyKey: 'race-key', label: 'Second' }),
 ]);
 expect(racing.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
 expect(racing.filter((result) => result.status === 'rejected').map((result) => (result as PromiseRejectedResult).reason.status)).toEqual([409]);
 expect(await rows("SELECT id FROM publication_drafts WHERE label IN ('First','Second')")).toHaveLength(1);
});

it('does not reuse a key across different users', async () => {
 const { env } = harness;
 const team = await createTeam(env, alice, 'Shared');
 await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(team.id, bob.id).run();
 const shared = await createDiagram(env, alice, teamSpace(team.id), 'shared.dg', 'flow');
 const input = { destinationType: 'website', label: 'Site', revisionPolicy: 'latest', idempotencyKey: 'same-key' } as const;
 const aliceDraft = await createPublicationDraft(env, alice, shared.id, input);
 const bobDraft = await createPublicationDraft(env, bob, shared.id, input);
 expect(bobDraft.id).not.toBe(aliceDraft.id);
 expect(bobDraft.actor).toBe(bob.id);
 expect(await rows('SELECT id FROM publication_drafts')).toHaveLength(2);
});

it('enforces the 20 draft cap per diagram under concurrent creates', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'flow.dg', 'flow');
 const other = await createDiagram(env, alice, 'u:alice', 'other.dg', 'flow');
 const results = await Promise.allSettled(Array.from({ length: 25 }, (_, index) => createPublicationDraft(env, alice, diagram.id, { destinationType: 'website', label: `Draft ${index}`, revisionPolicy: 'latest' })));
 expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(20);
 expect(results.filter((result) => result.status === 'rejected').map((result) => (result as PromiseRejectedResult).reason.status)).toEqual(Array(5).fill(409));
 expect(await rows('SELECT id FROM publication_drafts WHERE diagram_id = ?', diagram.id)).toHaveLength(20);
 expect(await status(createPublicationDraft(env, alice, other.id, { destinationType: 'website', label: 'Other', revisionPolicy: 'latest' }))).toBe('ok');
 await expect(env.DB.prepare("INSERT INTO publication_drafts (id, diagram_id, space, destination_type, label, revision_policy, actor, created_at, updated_at) VALUES ('raw', ?, 'u:alice', 'website', 'Raw', 'latest', 'alice', 0, 0)").bind(diagram.id).run()).rejects.toThrow();
});

it('cascades draft records when the diagram is deleted', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'flow.dg', 'flow');
 await createPublicationDraft(env, alice, diagram.id, { destinationType: 'github', label: 'Docs', revisionPolicy: 'latest' });
 await env.DB.prepare('DELETE FROM diagrams WHERE id = ?').bind(diagram.id).run();
 expect(await rows('SELECT id FROM publication_drafts')).toEqual([]);
});

it('does not consume save or new-diagram allowances', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'flow.dg', 'flow');
 const usage = () => rows('SELECT COALESCE(SUM(new_diagrams),0) AS created, COALESCE(SUM(saved_edits),0) AS saved FROM account_daily_usage WHERE user_id = ?', alice.id);
 const before = await usage();
 await createPublicationDraft(env, alice, diagram.id, { destinationType: 'website', label: 'Free', revisionPolicy: 'latest', idempotencyKey: 'allowance-check' });
 await createPublicationDraft(env, alice, diagram.id, { destinationType: 'website', label: 'Free', revisionPolicy: 'latest', idempotencyKey: 'allowance-check' });
 expect(await usage()).toEqual(before);
});

it('replays an existing pinned draft as unavailable after its snapshot is deleted', async () => {
 const { env } = harness;
 const diagram = await createDiagram(env, alice, 'u:alice', 'retry-pin.dg', 'flow');
 const pin = await captureSnapshot(env, alice, diagram.id, 'light');
 const input = { destinationType: 'website', label: 'Pinned retry', revisionPolicy: 'pinned', snapshotId: pin.id, idempotencyKey: 'pinned-retry' };
 const first = await createPublicationDraft(env, alice, diagram.id, input);
 await deleteSnapshot(env, alice, diagram.id, pin.id);
 const replay = await createPublicationDraft(env, alice, diagram.id, input);
 expect(replay).toMatchObject({ id: first.id, status: 'unavailable', revisionPolicy: 'pinned', snapshotId: pin.id });
 expect(await status(createPublicationDraft(env, alice, diagram.id, { ...input, label: 'Changed after delete' }))).toBe(409);
 expect(await rows('SELECT id FROM publication_drafts')).toHaveLength(1);
});
