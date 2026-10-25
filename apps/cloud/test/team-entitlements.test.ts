import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { accountSummary } from '../src/accounts.ts';
import { createDiagram, readCurrent, access } from '../src/diagrams.ts';
import { requireRole, roleIn, teamSpace } from '../src/spaces.ts';
import { acceptInvite, createInvite, createTeam, describeInvite, listTeams } from '../src/teams.ts';
import { alice, bob, database } from './helpers/database.ts';
import type { Env } from '../src/env.ts';

let env: Env;
let close: () => Promise<void>;

beforeEach(async () => {
  const db = await database();
  env = db.env;
  close = db.close;
});

afterEach(async () => {
  await close?.();
});

describe('team plan entitlements server security', () => {
  it('starts free by default and exposes teamWorkspaces boolean flag in summary', async () => {
    const summary = await accountSummary(env, alice);
    expect(summary.plan.id).toBe('free');
    expect(summary.plan.teamWorkspaces).toBe(false);
  });

  it('free user cannot create a team or join via invite', async () => {
    await expect(createTeam(env, alice, 'Alpha')).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('Contact'),
    });
    expect(await listTeams(env, alice)).toEqual([]);
  });

  it('paid contact user can create a team, invite another paid user, and that user can join', async () => {
    await env.DB.prepare("INSERT INTO account_plan_assignments (user_id, plan_id) VALUES ('alice', 'contact'), ('bob', 'contact')").run();

    const team = await createTeam(env, alice, 'Engineering');
    expect(team.name).toBe('Engineering');
    expect(team.role).toBe('owner');

    const invite = await createInvite(env, alice, team.id, 'editor');
    const described = await describeInvite(env, invite.token, bob);
    expect(described.team).toBe('Engineering');
    expect(described.role).toBe('editor');
    expect(described.member).toBe(false);

    const joined = await acceptInvite(env, invite.token, bob);
    expect(joined.id).toBe(team.id);
    expect(joined.role).toBe('editor');

    const bobTeams = await listTeams(env, bob);
    expect(bobTeams.some((t) => t.id === team.id)).toBe(true);
  });

  it('free user cannot join an existing invite and invite description remains accessible', async () => {
    await env.DB.prepare("INSERT INTO account_plan_assignments (user_id, plan_id) VALUES ('alice', 'contact')").run();
    const team = await createTeam(env, alice, 'Engineering');
    const invite = await createInvite(env, alice, team.id, 'editor');

    const described = await describeInvite(env, invite.token, bob);
    expect(described.team).toBe('Engineering');

    await expect(acceptInvite(env, invite.token, bob)).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('Contact'),
    });
  });

  it('existing team member on downgrade to free cannot read, write, or manage team workspace', async () => {
    await env.DB.prepare("INSERT INTO account_plan_assignments (user_id, plan_id) VALUES ('alice', 'contact'), ('bob', 'contact')").run();
    const team = await createTeam(env, alice, 'Engineering');
    const invite = await createInvite(env, alice, team.id, 'editor');
    await acceptInvite(env, invite.token, bob);

    const space = teamSpace(team.id);
    const created = await createDiagram(env, alice, space, 'arch.dg', 'flow');

    // Downgrade Bob to free
    await env.DB.prepare("DELETE FROM account_plan_assignments WHERE user_id = 'bob'").run();

    expect(await roleIn(env, bob, space)).toBeUndefined();
    expect(await listTeams(env, bob)).toEqual([]);

    await expect(requireRole(env, bob, space, 'read')).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('Contact'),
    });
    await expect(requireRole(env, bob, space, 'write')).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('Contact'),
    });
    await expect(requireRole(env, bob, space, 'manage')).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('Contact'),
    });

    await expect(createDiagram(env, bob, space, 'bob.dg', 'flow')).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('Contact'),
    });
    await expect(access(env, bob, created.id, 'read')).rejects.toMatchObject({
      status: 404,
    });
    const currentAlice = await access(env, alice, created.id, 'read');
    expect(await readCurrent(env, currentAlice)).toBe('flow');
  });

  it('personal space operations continue to work for free users', async () => {
    const created = await createDiagram(env, bob, 'u:bob', 'notes.dg', 'flow "personal"');
    const current = await access(env, bob, created.id, 'read');
    expect(await readCurrent(env, current)).toBe('flow "personal"');
    expect(await roleIn(env, bob, 'u:bob')).toBe('owner');
  });

  it('non-enabled custom plans fail closed', async () => {
    await env.DB.prepare("INSERT INTO account_plans (id, name, daily_new_diagrams, daily_saved_edits, team_workspaces) VALUES ('custom-basic', 'Custom Basic', 50, 2000, 0)").run();
    await env.DB.prepare("INSERT INTO account_plan_assignments (user_id, plan_id) VALUES ('alice', 'custom-basic')").run();

    const summary = await accountSummary(env, alice);
    expect(summary.plan.id).toBe('custom-basic');
    expect(summary.plan.teamWorkspaces).toBe(false);

    await expect(createTeam(env, alice, 'Alpha')).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('Contact'),
    });
  });
});
