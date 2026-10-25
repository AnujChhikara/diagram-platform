import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/engine.ts', () => ({ themeSvgFor: vi.fn(async (files: Record<string,string>, entry: string, theme: string, source: boolean) => `<svg width="100" height="80"><text>${files[entry]}${Object.values(files).join('')}</text>${source ? '<metadata id="dg-source" />' : ''}</svg>`) }));
import { database, alice, bob } from './helpers/database.ts';
import { deliveryAccess } from '../src/delivery-policy.ts';
import { parseCapturedDependencyIdentity } from '../src/source-bundle.ts';
import type { CapturedDependencyIdentity } from '../src/source-bundle.ts';
import { access, createDiagram, renameDiagram, saveDiagram, setShare, sourceRevision } from '../src/diagrams.ts';
import { captureSnapshot, readSnapshotIdentity } from '../src/render-snapshots.ts';
import { createTeam } from '../src/teams.ts';
import { sha256 } from '../src/crypto.ts';
const RENDERER_VERSION = '2';

let harness: Awaited<ReturnType<typeof database>>;
beforeAll(async () => { harness = await database({ teamAccess: true }); });
afterAll(async () => harness?.close());

beforeEach(async () => {
  await harness.env.DB.batch([
    harness.env.DB.prepare('DELETE FROM render_snapshots'),
    harness.env.DB.prepare('DELETE FROM diagrams'),
    harness.env.DB.prepare('DELETE FROM team_invites'),
    harness.env.DB.prepare('DELETE FROM teams'),
    harness.env.DB.prepare('DELETE FROM account_daily_usage'),
  ]);
});

async function makePrivateCapture(space = 'u:alice', creator = alice) {
  const model = await createDiagram(harness.env, creator, space, 'model.dg', 'model\nservice api "Old"');
  const view = await createDiagram(harness.env, creator, space, 'view.dg', 'architecture\nuse ./model.dg\nshow api');
  const viewRow = await access(harness.env, creator, view.id, 'read');
  const pin = await captureSnapshot(harness.env, creator, view.id, 'light');
  const manifest = await readSnapshotIdentity(harness.env, view.id, pin.id);
  return { model, view, viewRow, pin, manifest: manifest!, revision: sourceRevision(viewRow) };
}

describe('delivery policy', () => {
  it('allows exact private current access', async () => {
    const { env } = harness;
    const { view, manifest, revision } = await makePrivateCapture();
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(result).toEqual({ allowed: true, state: 'current' });
  });

  it('allows private access for a signed-in team viewer', async () => {
    const { env } = harness;
    const team = await createTeam(env, alice, 'Team');
    const space = team.space;
    await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'viewer', ?)").bind(team.id, bob.id, Date.now()).run();
    const { view, revision, manifest } = await makePrivateCapture(space, alice);
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space,
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: bob,
    });
    expect(result).toEqual({ allowed: true, state: 'current' });
  });

  it('denies private access to anonymous viewers', async () => {
    const { env } = harness;
    const { view, revision, manifest } = await makePrivateCapture();
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
    });
    expect(result).toEqual({ allowed: false, state: 'permission-denied' });
  });

  it('denies private access to outsiders', async () => {
    const { env } = harness;
    const { view, revision, manifest } = await makePrivateCapture();
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: bob,
    });
    expect(result).toEqual({ allowed: false, state: 'permission-denied' });
  });

  it('denies private access when creator is demoted', async () => {
    const { env } = harness;
    const team = await createTeam(env, alice, 'Team');
    const space = team.space;
    const { view, revision, manifest } = await makePrivateCapture(space, alice);
    await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?,?, 'owner', ?)").bind(team.id, bob.id, Date.now()).run();
    await env.DB.prepare("UPDATE team_members SET role='viewer' WHERE team_id=? AND user_id=?").bind(team.id, alice.id).run();
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space,
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(result).toEqual({ allowed: false, state: 'permission-denied' });
  });

  it('denies private access when creator membership is removed', async () => {
    const { env } = harness;
    const team = await createTeam(env, alice, 'Team');
    const space = team.space;
    const { view, revision, manifest } = await makePrivateCapture(space, alice);
    await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?,?, 'owner', ?)").bind(team.id, bob.id, Date.now()).run();
    await env.DB.prepare("DELETE FROM team_members WHERE team_id=? AND user_id=?").bind(team.id, alice.id).run();
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space,
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(result).toEqual({ allowed: false, state: 'permission-denied' });
  });

  it('denies private access when creator is deleted', async () => {
    const { env } = harness;
    const { view, revision, manifest } = await makePrivateCapture();
    const result = await deliveryAccess(env, {
      creatorId: 'deleted-user',
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(result).toEqual({ allowed: false, state: 'permission-denied' });
  });

  it('allows public access with a matching parent share hash', async () => {
    const { env } = harness;
    const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
    const token = (await setShare(env, alice, view.id, true))!;
    const pin = await captureSnapshot(env, alice, view.id, 'light', true);
    const manifest = await readSnapshotIdentity(env, view.id, pin.id);
    const viewRow = await access(env, alice, view.id, 'read');
    const revision = sourceRevision(viewRow);
    const parentHash = await sha256(token);
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest: manifest!,
      audience: 'public',
      parentShareHash: parentHash,
    });
    expect(result).toEqual({ allowed: true, state: 'current' });
  });

  it('denies public access when sharing is disabled', async () => {
    const { env } = harness;
    const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
    const token = (await setShare(env, alice, view.id, true))!;
    const pin = await captureSnapshot(env, alice, view.id, 'light', true);
    const manifest = await readSnapshotIdentity(env, view.id, pin.id);
    const viewRow = await access(env, alice, view.id, 'read');
    const revision = sourceRevision(viewRow);
    const parentHash = await sha256(token);
    await setShare(env, alice, view.id, false);
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest: manifest!,
      audience: 'public',
      parentShareHash: parentHash,
    });
    expect(result).toEqual({ allowed: false, state: 'permission-denied' });
  });

  it('denies public access after token rotation (old hash)', async () => {
    const { env } = harness;
    const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
    const token = (await setShare(env, alice, view.id, true))!;
    const pin = await captureSnapshot(env, alice, view.id, 'light', true);
    const manifest = await readSnapshotIdentity(env, view.id, pin.id);
    const viewRow = await access(env, alice, view.id, 'read');
    const revision = sourceRevision(viewRow);
    const oldHash = await sha256(token);
    await setShare(env, alice, view.id, false);
    await setShare(env, alice, view.id, true);
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest: manifest!,
      audience: 'public',
      parentShareHash: oldHash,
    });
    expect(result).toEqual({ allowed: false, state: 'permission-denied' });
  });

  it('denies public access after re-enable with a different token', async () => {
    const { env } = harness;
    const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
    const token = (await setShare(env, alice, view.id, true))!;
    const pin = await captureSnapshot(env, alice, view.id, 'light', true);
    const manifest = await readSnapshotIdentity(env, view.id, pin.id);
    const viewRow = await access(env, alice, view.id, 'read');
    const revision = sourceRevision(viewRow);
    const oldHash = await sha256(token);
    await setShare(env, alice, view.id, false);
    const newToken = (await setShare(env, alice, view.id, true))!;
    expect(newToken).not.toBe(token);
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest: manifest!,
      audience: 'public',
      parentShareHash: oldHash,
    });
    expect(result).toEqual({ allowed: false, state: 'permission-denied' });
  });

  it('keeps private access independent of parent sharing', async () => {
    const { env } = harness;
    const view = await createDiagram(env, alice, 'u:alice', 'view.dg', 'flow');
    await setShare(env, alice, view.id, false);
    const pin = await captureSnapshot(env, alice, view.id, 'light');
    const manifest = await readSnapshotIdentity(env, view.id, pin.id);
    const viewRow = await access(env, alice, view.id, 'read');
    const revision = sourceRevision(viewRow);
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest: manifest!,
      audience: 'private',
      viewer: alice,
      parentShareHash: null,
    });
    expect(result).toEqual({ allowed: true, state: 'current' });
  });

  it('allows stale when a dependency is renamed but rights are positive', async () => {
    const { env } = harness;
    const { model, view, revision, manifest } = await makePrivateCapture();
    await renameDiagram(env, alice, model.id, 'renamed.dg');
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(result).toEqual({ allowed: true, state: 'stale' });
  });

  it('denies access when a dependency moves to another space', async () => {
    const { env } = harness;
    const { model, view, revision, manifest } = await makePrivateCapture();
    await env.DB.prepare("UPDATE diagrams SET space='u:bob' WHERE id=?").bind(model.id).run();
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(result).toEqual({ allowed: false, state: 'permission-denied' });
  });

  it('returns unknown when a captured dependency is missing', async () => {
    const { env } = harness;
    const manifest: CapturedDependencyIdentity = {
      version: 1,
      persisted: true,
      entryPath: 'view.dg',
      entries: [{ diagramId: 'missing-id', originalSpace: 'u:alice', path: 'view.dg', revision: 'rev', version: 1, sourceDigest: 'a'.repeat(43) }],
    };
    const parsed = parseCapturedDependencyIdentity(manifest, { diagramId: 'missing-id', space: 'u:alice', revision: 'rev' });
    expect(parsed).not.toBeNull();
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: 'missing-id',
      space: 'u:alice',
      snapshotRevision: 'rev',
      capturedRendererVersion: RENDERER_VERSION,
      manifest: parsed,
      audience: 'private',
      viewer: alice,
    });
    expect(result).toEqual({ allowed: false, state: 'unknown' });
  });

  it('returns stale when revision changes', async () => {
    const { env } = harness;
    const { model, view, revision, manifest } = await makePrivateCapture();
    await saveDiagram(env, alice, model.id, 'model\nservice api "New"', model.version, true, model.revision);
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(result).toEqual({ allowed: true, state: 'stale' });
  });

  it('returns stale when version changes', async () => {
    const { env } = harness;
    const { model, view, revision, manifest } = await makePrivateCapture();
    await saveDiagram(env, alice, model.id, 'model\nservice api "New"', model.version, true, model.revision);
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(result).toEqual({ allowed: true, state: 'stale' });
  });

  it('returns stale when renderer version changes', async () => {
    const { env } = harness;
    const { view, revision, manifest } = await makePrivateCapture();
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: '1',
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(result).toEqual({ allowed: true, state: 'stale' });
  });

  it('returns unknown for malformed manifest with zero DB queries', async () => {
    const { env } = harness;
    let queries = 0;
    const originalPrepare = env.DB.prepare.bind(env.DB);
    const restore = () => { env.DB = originalDb as any; };
    const originalDb = env.DB;
    env.DB = new Proxy(originalDb, {
      get(target, prop, receiver) {
        if (prop === 'prepare') return (sql: string) => { queries++; return originalPrepare(sql); };
        return Reflect.get(target, prop, receiver);
      },
    }) as any;
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: 'view-id',
      space: 'u:alice',
      snapshotRevision: 'rev',
      capturedRendererVersion: RENDERER_VERSION,
      manifest: null,
      audience: 'private',
      viewer: alice,
    });
    restore();
    expect(result).toEqual({ allowed: false, state: 'unknown' });
    expect(queries).toBe(0);
  });

  it('returns unknown for invalid audience', async () => {
    const { env } = harness;
    const { view, revision, manifest } = await makePrivateCapture();
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'bogus' as any,
    });
    expect(result).toEqual({ allowed: false, state: 'unknown' });
  });

  it('returns unknown on DB failure', async () => {
    const { env } = harness;
    const { view, revision, manifest } = await makePrivateCapture();
    const originalDb = env.DB;
    const originalPrepare = env.DB.prepare.bind(env.DB);
    env.DB = new Proxy(originalDb, {
      get(target, prop, receiver) {
        if (prop === 'prepare') return () => { throw new Error('boom'); };
        return Reflect.get(target, prop, receiver);
      },
    }) as any;
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    env.DB = originalDb as any;
    expect(result).toEqual({ allowed: false, state: 'unknown' });
  });

  it('does not cache: membership change after success is denied', async () => {
    const { env } = harness;
    const team = await createTeam(env, alice, 'Team');
    const space = team.space;
    const { view, revision, manifest } = await makePrivateCapture(space, alice);
    await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?,?, 'owner', ?)").bind(team.id, bob.id, Date.now()).run();
    const first = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space,
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(first).toEqual({ allowed: true, state: 'current' });
    await env.DB.prepare("UPDATE team_members SET role='viewer' WHERE team_id=? AND user_id=?").bind(team.id, alice.id).run();
    const second = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space,
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });
    expect(second).toEqual({ allowed: false, state: 'permission-denied' });
  });

  it('handles 64 entries within 8 DB queries', async () => {
    const { env } = harness;
    const count = 64;
    const ids: string[] = [];
    const entries: CapturedDependencyIdentity['entries'] = [];
    for (let i = 0; i < count; i++) {
      const id = crypto.randomUUID();
      ids.push(id);
      const name = `m${i}.dg`;
      const day = `2026-01-0${Math.floor(i / 20) + 1}`;
      await env.DB.prepare("INSERT INTO diagrams (id,user_id,space,name,kind,title,version,size,created_at,updated_at,source_key,write_actor,write_day) VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?)")
        .bind(id, alice.id, 'u:alice', name, 'model', null, 10, Date.now(), Date.now(), null, alice.id, day).run();
      entries.push({ diagramId: id, originalSpace: 'u:alice', path: name, revision: `users/alice/diagrams/${id}/v1.dg`, version: 1, sourceDigest: 'a'.repeat(43) });
    }
    const manifest: CapturedDependencyIdentity = {
      version: 1,
      persisted: true,
      entryPath: 'm0.dg',
      entries,
    };
    const parsed = parseCapturedDependencyIdentity(manifest, { diagramId: ids[0]!, space: 'u:alice', revision: `users/alice/diagrams/${ids[0]}/v1.dg` });
    expect(parsed).not.toBeNull();
    let queries = 0;
    const originalDb = env.DB;
    const originalPrepare = env.DB.prepare.bind(env.DB);
    env.DB = new Proxy(originalDb, {
      get(target, prop, receiver) {
        if (prop === 'prepare') return (sql: string) => { queries++; return originalPrepare(sql); };
        return Reflect.get(target, prop, receiver);
      },
    }) as any;
    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: ids[0]!,
      space: 'u:alice',
      snapshotRevision: `users/alice/diagrams/${ids[0]}/v1.dg`,
      capturedRendererVersion: RENDERER_VERSION,
      manifest: parsed,
      audience: 'private',
      viewer: alice,
    });
    env.DB = originalDb as any;
    expect(result).toEqual({ allowed: true, state: 'current' });
    expect(queries).toBeLessThanOrEqual(8);
  });

  it('does not resolve a deleted captured dependency by path or source', async () => {
    const { env } = harness;
    const { model, view, revision, manifest } = await makePrivateCapture();
    await env.DB.prepare('DELETE FROM diagrams WHERE id = ?').bind(model.id).run();
    const replacement = await createDiagram(env, alice, 'u:alice', 'model.dg', 'model\nservice api "Old"');
    expect(replacement.id).not.toBe(model.id);

    let queries = 0;
    const originalDb = env.DB;
    const originalPrepare = env.DB.prepare.bind(env.DB);
    env.DB = new Proxy(originalDb, {
      get(target, prop, receiver) {
        if (prop === 'prepare') return (sql: string) => { queries++; return originalPrepare(sql); };
        return Reflect.get(target, prop, receiver);
      },
    }) as any;

    let r2Writes = 0;
    const originalBucket = env.BUCKET;
    env.BUCKET = new Proxy(originalBucket, {
      get(target, prop, receiver) {
        if (prop === 'put' || prop === 'delete') return (...args: any[]) => { r2Writes++; return (target as any)[prop](...args); };
        return Reflect.get(target, prop, receiver);
      },
    }) as any;

    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: view.id,
      space: 'u:alice',
      snapshotRevision: revision,
      capturedRendererVersion: RENDERER_VERSION,
      manifest,
      audience: 'private',
      viewer: alice,
    });

    env.DB = originalDb as any;
    env.BUCKET = originalBucket as any;

    expect(result).toEqual({ allowed: false, state: 'unknown' });
    expect(r2Writes).toBe(0);
  });

  it('handles 64 entries in a team space within 8 DB prepares', async () => {
    const { env } = harness;
    const team = await createTeam(env, alice, 'Team');
    const space = team.space;
    await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?, ?, 'viewer', ?)").bind(team.id, bob.id, Date.now()).run();

    const count = 64;
    const ids: string[] = [];
    const entries: CapturedDependencyIdentity['entries'] = [];
    for (let i = 0; i < count; i++) {
      const id = crypto.randomUUID();
      ids.push(id);
      const name = `m${i}.dg`;
      const day = `2026-01-0${Math.floor(i / 20) + 1}`;
      await env.DB.prepare("INSERT INTO diagrams (id,user_id,space,name,kind,title,version,size,created_at,updated_at,source_key,write_actor,write_day) VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?)")
        .bind(id, alice.id, space, name, 'model', null, 10, Date.now(), Date.now(), null, alice.id, day).run();
      entries.push({ diagramId: id, originalSpace: space, path: name, revision: `users/alice/diagrams/${id}/v1.dg`, version: 1, sourceDigest: 'a'.repeat(43) });
    }
    const manifest: CapturedDependencyIdentity = {
      version: 1,
      persisted: true,
      entryPath: entries[0]!.path,
      entries,
    };
    const parsed = parseCapturedDependencyIdentity(manifest, { diagramId: ids[0]!, space, revision: `users/alice/diagrams/${ids[0]}/v1.dg` });
    expect(parsed).not.toBeNull();

    let queries = 0;
    const originalDb = env.DB;
    const originalPrepare = env.DB.prepare.bind(env.DB);
    env.DB = new Proxy(originalDb, {
      get(target, prop, receiver) {
        if (prop === 'prepare') return (sql: string) => { queries++; return originalPrepare(sql); };
        return Reflect.get(target, prop, receiver);
      },
    }) as any;

    let r2Writes = 0;
    const originalBucket = env.BUCKET;
    env.BUCKET = new Proxy(originalBucket, {
      get(target, prop, receiver) {
        if (prop === 'put' || prop === 'delete') return (...args: any[]) => { r2Writes++; return (target as any)[prop](...args); };
        return Reflect.get(target, prop, receiver);
      },
    }) as any;

    const result = await deliveryAccess(env, {
      creatorId: alice.id,
      diagramId: ids[0]!,
      space,
      snapshotRevision: `users/alice/diagrams/${ids[0]}/v1.dg`,
      capturedRendererVersion: RENDERER_VERSION,
      manifest: parsed,
      audience: 'private',
      viewer: bob,
    });

    env.DB = originalDb as any;
    env.BUCKET = originalBucket as any;

    expect(result).toEqual({ allowed: true, state: 'current' });
    expect(queries).toBeLessThanOrEqual(8);
    expect(queries).toBeGreaterThan(0);
    expect(r2Writes).toBe(0);
  });
});
