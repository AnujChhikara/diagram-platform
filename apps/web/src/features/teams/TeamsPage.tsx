import { LoadingRows } from "../../components/Loading.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  acceptInvite,
  createInvite,
  createTeam,
  deleteTeam,
  describeInvite,
  listInvites,
  listMembers,
  listTeams,
  removeMember,
  renameTeam,
  revokeInvite,
  setMemberRole,
  type Member,
  type Role,
  type Team,
  type TeamInvite,
} from "../../shared/cloud.ts";
import { confirmDialog, promptDialog } from "../../shared/confirm.ts";
import { timeAgo } from "../../shared/time.ts";
import { toast } from "../../shared/ui.ts";
import { keys } from "../../app/keys.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { AuthGate } from "../../components/AuthGate.tsx";

const ROLE_LABEL: Record<Role, string> = { owner: "Owner", editor: "Editor", viewer: "Viewer" };
const ROLE_SENTENCE: Record<Role, string> = {
  owner: "You're an owner: you can manage members and the team.",
  editor: "You're an editor: you can create and edit diagrams.",
  viewer: "You're a viewer: you can look but not change anything.",
};

function initials(member: Member): string {
  return (member.name ?? member.email)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

export function TeamsPage() {
  usePageMeta("Teams · dg");
  return (
    <AuthGate
      local={
        <>
          <h1 className="gate-title">Teams need the cloud version of dg</h1>
          <p className="gate-lead">Run pnpm dev:cloud to try them.</p>
        </>
      }
      signedOut={
        <>
          <h1 className="gate-title">Sign in to create a team</h1>
          <p className="gate-lead">Sign in to create a team or see the teams you're in.</p>
        </>
      }
    >
      {(user) => <Teams key={user.id} userId={user.id} />}
    </AuthGate>
  );
}

function Teams({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [newName, setNewName] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("editor");
  const [freshInvite, setFreshInvite] = useState<{ teamId: string; url: string } | undefined>(undefined);

  const selected = params.get("team") ?? undefined;
  const inviteToken = params.get("invite") ?? undefined;

  const teams = useQuery({ queryKey: keys.private.teams(userId), queryFn: ({ signal }) => listTeams(signal), staleTime: 30_000 });
  const roster = teams.data ?? [];
  const team: Team | undefined = teams.isSuccess ? roster.find((item) => item.id === selected) ?? roster[0] : undefined;
  const activeId = team?.id;
  const activeTeamRef = useRef(activeId);
  activeTeamRef.current = activeId;
  const freshInviteUrl = freshInvite?.teamId === activeId ? freshInvite?.url : undefined;

  useEffect(() => { setFreshInvite(undefined); setInviteRole("editor"); }, [activeId]);

  const select = (id: string | undefined): void => {
    const next = new URLSearchParams(params);
    if (id) next.set("team", id);
    else next.delete("team");
    next.delete("invite");
    setParams(next, { replace: true });
  };

  const invalidateTeams = (): void => {
    void queryClient.invalidateQueries({ queryKey: keys.private.teams(userId) });
  };

  const create = useMutation({
    mutationFn: (name: string) => createTeam(name),
    onSuccess: (team) => {
      setNewName("");
      invalidateTeams();
      select(team.id);
      toast(`Created ${team.name}`);
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not create the team", "error"),
  });

  const members = useQuery({
    queryKey: keys.private.members(userId, activeId ?? ""),
    queryFn: ({ signal }) => listMembers(activeId!, signal),
    enabled: Boolean(activeId),
    staleTime: 15_000,
  });

  const invites = useQuery({
    queryKey: keys.private.invites(userId, activeId ?? ""),
    queryFn: ({ signal }) => listInvites(activeId!, signal),
    enabled: Boolean(activeId) && team?.role === "owner",
    staleTime: 15_000,
  });

  const role = useMutation({
    mutationFn: (input: { teamId: string; userId: string; role: Role }) => setMemberRole(input.teamId, input.userId, input.role),
    onSuccess: (_, input) => {
      void queryClient.invalidateQueries({ queryKey: keys.private.members(userId, input.teamId) });
      invalidateTeams();
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not change the role", "error"),
  });

  const kick = useMutation({
    mutationFn: (input: { teamId: string; userId: string }) => removeMember(input.teamId, input.userId),
    onSuccess: (_, input) => {
      void queryClient.invalidateQueries({ queryKey: keys.private.members(userId, input.teamId) });
      invalidateTeams();
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not remove them", "error"),
  });

  const invite = useMutation({
    mutationFn: (input: { teamId: string; role: Role }) => createInvite(input.teamId, input.role),
    onSuccess: (made, input) => {
      if (activeTeamRef.current === input.teamId) setFreshInvite({ teamId: input.teamId, url: made.url });
      void queryClient.invalidateQueries({ queryKey: keys.private.invites(userId, input.teamId) });
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not create the link", "error"),
  });

  const revoke = useMutation({
    mutationFn: (input: { teamId: string; inviteId: string }) => revokeInvite(input.teamId, input.inviteId),
    onSuccess: (_, input) => {
      setFreshInvite(undefined);
      void queryClient.invalidateQueries({ queryKey: keys.private.invites(userId, input.teamId) });
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not revoke the link", "error"),
  });

  const rename = useMutation({
    mutationFn: (input: { teamId: string; name: string }) => renameTeam(input.teamId, input.name),
    onSuccess: () => invalidateTeams(),
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not rename", "error"),
  });

  const drop = useMutation({
    mutationFn: (teamId: string) => deleteTeam(teamId),
    onSuccess: () => {
      invalidateTeams();
      select(undefined);
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not delete the team", "error"),
  });

  const accept = useMutation({
    mutationFn: (token: string) => acceptInvite(token),
    onSuccess: (team) => {
      invalidateTeams();
      select(team.id);
      toast(`Welcome to ${team.name}`);
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not join", "error"),
  });


  useEffect(() => {
    if (roster.length === 0 || inviteToken) return;
    if (selected && roster.some((item) => item.id === selected)) return;
    const next = new URLSearchParams(params);
    next.set("team", roster[0]!.id);
    setParams(next, { replace: true });
  }, [roster, selected, params, setParams, inviteToken]);

  const onLeave = async (current: Team): Promise<void> => {
    const sure = await confirmDialog({
      title: `Leave ${current.name}?`,
      message: "You lose access to its diagrams until someone invites you again.",
      action: "Leave",
      danger: true,
    });
    if (!sure) return;
    kick.mutate({ teamId: current.id, userId });
  };

  const onDeleteTeam = async (current: Team): Promise<void> => {
    const sure = await confirmDialog({
      title: `Delete ${current.name}?`,
      message: "The team and every diagram in it are deleted for everyone, with their history and share links. This can't be undone.",
      action: "Delete team",
      danger: true,
    });
    if (!sure) return;
    drop.mutate(current.id);
  };

  const onRenameTeam = async (current: Team): Promise<void> => {
    const name = await promptDialog({ title: "Rename team", label: "Name", value: current.name, action: "Rename" });
    if (!name || name === current.name) return;
    rename.mutate({ teamId: current.id, name });
  };

  return (
    <main id="main" className="container teams">
      <div className="teams-head">
        <div>
          <h1>Teams</h1>
          <p className="teams-lead">Share a workspace of diagrams with the people you work with. Owners manage members; editors change diagrams; viewers look.</p>
        </div>
      </div>

      {inviteToken ? <InviteCard userId={userId} token={inviteToken} onAccept={(token) => accept.mutate(token)} pending={accept.isPending} /> : null}

      {teams.isError ? <div role="alert"><p>{teams.error instanceof Error ? teams.error.message : "Could not load your teams"}</p><button className="btn" type="button" onClick={() => void teams.refetch()}>Try again</button></div> : teams.isPending ? <LoadingRows label="Loading your teams…" /> : <div className="teams-layout">
        <aside className="teams-list-pane">
          <form
            className="team-create"
            onSubmit={(event) => {
              event.preventDefault();
              const name = newName.trim();
              if (!name) return;
              create.mutate(name);
            }}
          >
            <input
              type="text"
              className="team-create-name"
              name="name"
              maxLength={60}
              placeholder="New team name"
              aria-label="New team name"
              required
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
            />
            <button className="btn btn-primary" type="submit" disabled={create.isPending}>
              Create
            </button>
          </form>
          <ul className="team-list" role="list">
            {roster.map((item) => (
              <li key={item.id}>
                <button className="team-item" type="button" aria-current={item.id === activeId} onClick={() => select(item.id)}>
                  <strong>{item.name}</strong>
                  <span>{`${ROLE_LABEL[item.role]} · ${item.members} member${item.members === 1 ? "" : "s"}`}</span>
                </button>
              </li>
            ))}
            {roster.length === 0 ? <li className="team-empty">No teams yet. Create one, or open an invite link someone sent you.</li> : null}
          </ul>
        </aside>

        <section className="team-detail" aria-live="polite">
          {!team ? (
            <div className="detail-empty">
              <p>{roster.length ? "Pick a team to see its members and invite links." : "Create your first team on the left."}</p>
            </div>
          ) : (
            <>
              <div className="detail-title">
                <div>
                  <h2>{team.name}</h2>
                  <p>{ROLE_SENTENCE[team.role]}</p>
                </div>
                <div className="detail-actions">
                  {team.role === "owner" ? (
                    <button className="btn" type="button" onClick={() => void onRenameTeam(team)}>
                      Rename
                    </button>
                  ) : null}
                  <AppLink className="btn btn-primary" href={`/diagrams?space=${encodeURIComponent(team.space)}`}>
                    Open workspace
                  </AppLink>
                </div>
              </div>

              <section className="team-section">
                <h3>{members.data ? `Members (${members.data.length})` : "Members"}</h3>
                {members.isPending ? <LoadingRows label="Loading members…" /> : members.isError ? <div role="alert"><p>{members.error instanceof Error ? members.error.message : "Could not load members"}</p><button className="btn" type="button" onClick={() => void members.refetch()}>Retry members</button></div> : null}
                <ul className="member-list">
                  {(members.data ?? []).map((member) => (
                    <li className="member-row" key={member.userId}>
                      <span className="avatar">{initials(member)}</span>
                      <div className="member-who">
                        <strong>{`${member.name ?? member.email}${member.userId === userId ? " (you)" : ""}`}</strong>
                        <span>{member.email}</span>
                      </div>
                      {team.role === "owner" ? (
                        <>
                          <select
                            className="select member-role"
                            aria-label={`Role for ${member.email}`}
                            value={member.role}
                            onChange={(event) => role.mutate({ teamId: team.id, userId: member.userId, role: event.target.value as Role })}
                          >
                            <option value="owner">Owner</option>
                            <option value="editor">Editor</option>
                            <option value="viewer">Viewer</option>
                          </select>
                          {member.userId !== userId ? (
                            <button
                              className="btn btn-ghost member-remove"
                              type="button"
                              onClick={async () => {
                                const sure = await confirmDialog({
                                  title: `Remove ${member.name ?? member.email}?`,
                                  message: "They lose access to this team's diagrams straight away.",
                                  action: "Remove",
                                  danger: true,
                                });
                                if (!sure) return;
                                kick.mutate({ teamId: team.id, userId: member.userId });
                              }}
                            >
                              Remove
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <span className="pill">{ROLE_LABEL[member.role]}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>

              {team.role === "owner" ? (
                <section className="team-section">
                  <h3>Invite people</h3>
                  <p className="section-lead">Anyone with the link can join with the role you pick, for 7 days. Send it to them directly.</p>
                  <div className="invite-create">
                    <select className="select" aria-label="Role for people who join with the link" value={inviteRole} onChange={(event) => setInviteRole(event.target.value as Role)}>
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button className="btn" type="button" disabled={invite.isPending} onClick={() => invite.mutate({ teamId: team.id, role: inviteRole })}>
                      Create invite link
                    </button>
                  </div>
                  {freshInviteUrl ? (
                    <div className="token-reveal">
                      <p>New invite link. Copy it now; it isn't shown again.</p>
                      <div className="share-row">
                        <input type="text" readOnly value={freshInviteUrl} className="share-url" aria-label="Invite link" onFocus={(event) => event.currentTarget.select()} />
                        <button
                          className="btn btn-primary"
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(freshInviteUrl);
                              toast("Copied");
                            } catch {
                              toast("Could not copy; select the text instead", "error");
                            }
                          }}
                        >
                          Copy
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {invites.isPending ? <LoadingRows label="Loading invite links…" /> : invites.isError ? <div role="alert"><p>{invites.error instanceof Error ? invites.error.message : "Could not load invites"}</p><button className="btn" type="button" onClick={() => void invites.refetch()}>Retry invites</button></div> : null}
                  {(invites.data ?? []).length > 0 ? (
                    <ul className="invite-list">
                      {(invites.data ?? []).map((item: TeamInvite) => (
                        <li className="invite-row" key={item.id}>
                          <span>{`${ROLE_LABEL[item.role]} link · made ${timeAgo(item.createdAt)} · expires ${new Date(item.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`}</span>
                          <button className="btn btn-ghost" type="button" onClick={() => revoke.mutate({ teamId: team.id, inviteId: item.id })}>
                            Revoke
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              ) : null}

              <section className="team-section team-danger">
                <h3>Leave or delete</h3>
                <div className="danger-actions">
                  <button className="btn btn-danger" type="button" onClick={() => void onLeave(team)}>
                    Leave team
                  </button>
                  {team.role === "owner" ? (
                    <button className="btn btn-danger" type="button" onClick={() => void onDeleteTeam(team)}>
                      Delete team
                    </button>
                  ) : null}
                </div>
              </section>
            </>
          )}
        </section>
      </div>}
    </main>
  );
}

function InviteCard({ userId, token, onAccept, pending }: { userId: string; token: string; onAccept: (token: string) => void; pending: boolean }) {
  const invite = useQuery({ queryKey: [...keys.private.forUser(userId), "invite", token], queryFn: ({ signal }) => describeInvite(token, signal), staleTime: 60_000, retry: false });
  if (invite.status === "error") {
    return (
      <section className="invite-card">
        <h2>Team invite</h2>
        <p>{invite.error instanceof Error ? invite.error.message : "This invite link doesn't work."}</p>
      </section>
    );
  }
  if (!invite.data) {
    return (
      <section className="invite-card">
        <h2>Team invite</h2>
        <p>Checking the invite…</p>
      </section>
    );
  }
  const info = invite.data;
  return (
    <section className="invite-card">
      <h2>Team invite</h2>
      <p>
        You're invited to join <strong>{info.team}</strong> as {info.role === "editor" ? "an editor" : "a viewer"}.
      </p>
      {info.member ? <p className="section-lead">You're already a member of this team.</p> : null}
      {!info.member ? (
        <button className="btn btn-primary" type="button" disabled={pending} onClick={() => onAccept(token)}>
          {`Join ${info.team}`}
        </button>
      ) : null}
    </section>
  );
}
