import { LoadingRows } from "../../components/Loading.tsx";
import { fetchAccount } from "../../shared/account-api.ts";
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
      {(user) => <PaidTeamAccess key={user.id} userId={user.id} />}
    </AuthGate>
  );
}

function PaidTeamAccess({ userId }: { userId: string }) {
  const accountQuery = useQuery({
    queryKey: keys.private.account(userId),
    queryFn: ({ signal }) => fetchAccount(signal),
    staleTime: 30_000,
  });

  if (accountQuery.isPending) {
    return <LoadingRows label="Checking team access" rows={3} />;
  }

  if (accountQuery.isError) {
    return (
      <main id="main" className="mx-auto w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] py-12 pb-24 teams-page">
        <div className="teams-error-panel">
          <p className="teams-error-message">
            {accountQuery.error instanceof Error
              ? accountQuery.error.message
              : "Could not load your account information."}
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => accountQuery.refetch()}
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (accountQuery.data?.plan.teamWorkspaces !== true) {
    const returnQuery = window.location.search;
    const hasInvite = new URLSearchParams(returnQuery).has("invite");

    return (
      <main id="main" className="mx-auto w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] py-12 pb-24 teams-page">
        <div className="max-w-[800px] p-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] flex flex-col gap-6">
          <div>
            <h1 className="gate-title text-[28px] font-bold tracking-tight">Team workspaces are a paid feature</h1>
            <p className="gate-lead mt-2 max-w-[56ch] text-[color:var(--text-muted)] text-base leading-relaxed">
              Shared workspaces bring your team diagrams, member roles, and version history together.
            </p>
          </div>
          {hasInvite && (
            <p className="teams-invite-hint mt-3 text-sm text-[var(--text-muted)]">
              Keep this invitation link to join after team access is enabled.
            </p>
          )}
          <div className="flex flex-wrap gap-3 mt-6">
            <a className="btn btn-primary" href="mailto:anuj.dev.in@gmail.com">
              Contact to Chat
            </a>
            <AppLink className="btn btn-secondary" href="/#pricing">
              View Pricing
            </AppLink>
          </div>
        </div>
      </main>
    );
  }

  return <Teams userId={userId} />;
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
    <main id="main" className="mx-auto w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] py-12 pb-24 teams">
      <div className="teams-head">
        <div>
          <h1 className="text-[clamp(28px,3.4vw,36px)] tracking-[-0.035em]">Teams</h1>
          <p className="teams-lead mt-2 mb-7 max-w-[44em] text-[color:var(--text-muted)]">Share a workspace of diagrams with the people you work with. Owners manage members; editors change diagrams; viewers look.</p>
        </div>
      </div>

      {inviteToken ? <InviteCard userId={userId} token={inviteToken} onAccept={(token) => accept.mutate(token)} pending={accept.isPending} /> : null}
      {teams.isError ? <div role="alert"><p>{teams.error instanceof Error ? teams.error.message : "Could not load your teams"}</p><button className="btn" type="button" onClick={() => void teams.refetch()}>Try again</button></div> : teams.isPending ? <LoadingRows label="Loading your teams…" /> : <div className="teams-layout grid grid-cols-[280px_minmax(0,1fr)] gap-6 items-start max-[820px]:grid-cols-1">
        <aside className="teams-list-pane grid gap-4 p-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          <form
            className="team-create flex flex-col sm:flex-row gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const name = newName.trim();
              if (!name) return;
              create.mutate(name);
            }}
          >
            <input
              type="text"
              className="team-create-name flex-none sm:flex-1 min-w-0 h-[44px] min-h-[44px] shrink-0 px-3.5 border border-[var(--border-strong)] rounded-xl bg-[var(--surface)] text-[color:var(--text)] text-sm font-[inherit]"
              name="name"
              maxLength={60}
              placeholder="New team name"
              aria-label="New team name"
              required
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
            />
            <button className="btn btn-primary h-[44px] px-4" type="submit" disabled={create.isPending}>
              Create
            </button>
          </form>
          <ul className="team-list grid gap-1 m-0 p-0 list-none" role="list">
            {roster.map((item) => (
              <li key={item.id}>
                <button className={"team-item grid gap-0.5 w-full p-2.5 px-3 border border-transparent rounded-[var(--radius)] bg-transparent text-[color:var(--text)] text-left cursor-pointer " + (item.id === activeId ? "border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]" : "hover:bg-[var(--surface-2)]")} type="button" aria-current={item.id === activeId} onClick={() => select(item.id)}>
                  <strong>{item.name}</strong>
                  <span className="text-[color:var(--text-faint)] text-[12.5px]">{`${ROLE_LABEL[item.role]} · ${item.members} member${item.members === 1 ? "" : "s"}`}</span>
                </button>
              </li>
            ))}
            {roster.length === 0 ? <li className="team-empty text-[color:var(--text-faint)] text-sm p-2 px-1">No teams yet. Create one, or open an invite link someone sent you.</li> : null}
          </ul>
        </aside>

        <section className="team-detail grid gap-6 min-w-0 p-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)]" aria-live="polite">
          {!team ? (
            <div className="detail-empty text-[color:var(--text-faint)] text-sm p-2 px-1">
              <p>{roster.length ? "Pick a team to see its members and invite links." : "Create your first team on the left."}</p>
            </div>
          ) : (
            <>
              <div className="detail-title flex items-start justify-between gap-4 flex-wrap">
                <div>
                  <h2 className="text-2xl tracking-[-0.03em]">{team.name}</h2>
                  <p className="mt-1 text-[color:var(--text-muted)] text-sm">{ROLE_SENTENCE[team.role]}</p>
                </div>
                <div className="detail-actions flex gap-2">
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

              <section className="team-section grid gap-4 p-5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]">
                <h3 className="text-[15px]">{members.data ? `Members (${members.data.length})` : "Members"}</h3>
                {members.isPending ? <LoadingRows label="Loading members…" /> : members.isError ? <div role="alert"><p>{members.error instanceof Error ? members.error.message : "Could not load members"}</p><button className="btn" type="button" onClick={() => void members.refetch()}>Retry members</button></div> : null}
                <ul className="member-list grid m-0 p-0 list-none">
                  {(members.data ?? []).map((member) => (
                    <li className="member-row flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 py-3 border-t border-[var(--border)] first:border-t-0" key={member.userId}>
                      <span className="avatar flex-none inline-grid place-items-center w-9 h-9 rounded-full bg-[var(--surface-2)] text-sm font-semibold">{initials(member)}</span>
                      <div className="member-who grid flex-[1_1_calc(100%_-_48px)] sm:flex-1 min-w-0 pr-2">
                        <strong>{`${member.name ?? member.email}${member.userId === userId ? " (you)" : ""}`}</strong>
                        <span className="text-[color:var(--text-faint)] text-[12.5px] break-all sm:break-words">{member.email}</span>
                      </div>
                      {team.role === "owner" ? (
                        <>
                          <select
                            className="select member-role w-auto h-[44px] max-[640px]:ml-12"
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
                <section className="team-section grid gap-4 p-5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]">
                  <h3 className="text-[15px]">Invite people</h3>
                  <p className="section-lead text-[color:var(--text-muted)] text-[13.5px]">Anyone with the link can join with the role you pick, for 7 days. Send it to them directly.</p>
                  <div className="invite-create flex flex-col sm:flex-row gap-2">
                    <select className="select h-[44px]" aria-label="Role for people who join with the link" value={inviteRole} onChange={(event) => setInviteRole(event.target.value as Role)}>
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button className="btn h-[44px] px-4" type="button" disabled={invite.isPending} onClick={() => invite.mutate({ teamId: team.id, role: inviteRole })}>
                      Create invite link
                    </button>
                  </div>
                  {freshInviteUrl ? (
                    <div className="token-reveal grid gap-2 p-3 rounded-[var(--radius)] bg-[var(--surface-2)] border border-[var(--border)]">
                      <p className="text-[13.5px] font-[520]">New invite link. Copy it now; it isn't shown again.</p>
                      <div className="share-row flex gap-2">
                        <input type="text" readOnly value={freshInviteUrl} className="share-url flex-1 min-w-0 h-[44px] px-3.5 border border-[var(--border-strong)] rounded-xl bg-[var(--surface)] text-sm" aria-label="Invite link" onFocus={(event) => event.currentTarget.select()} />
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
                    <ul className="invite-list grid m-0 p-0 list-none">
                      {(invites.data ?? []).map((item: TeamInvite) => (
                        <li className="invite-row flex items-center gap-3 py-2.5 border-t border-[var(--border)] first:border-t-0" key={item.id}>
                          <span className="flex-1 text-[color:var(--text-muted)] text-[13.5px]">{`${ROLE_LABEL[item.role]} link · made ${timeAgo(item.createdAt)} · expires ${new Date(item.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`}</span>
                          <button className="btn btn-ghost" type="button" onClick={() => revoke.mutate({ teamId: team.id, inviteId: item.id })}>
                            Revoke
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              ) : null}

              <section className="team-section team-danger grid gap-4 p-5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]">
                <h3 className="text-[15px]">Leave or delete</h3>
                <div className="danger-actions flex gap-2 flex-wrap">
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
      <section className="invite-card grid justify-items-start gap-4 mb-6 p-6 border border-[var(--border)] rounded-2xl bg-[var(--surface)]">
        <h2 className="text-[18px]">Team invite</h2>
        <p>{invite.error instanceof Error ? invite.error.message : "This invite link doesn't work."}</p>
      </section>
    );
  }
  if (!invite.data) {
    return (
      <section className="invite-card grid justify-items-start gap-4 mb-6 p-6 border border-[var(--border)] rounded-2xl bg-[var(--surface)]">
        <h2 className="text-[18px]">Team invite</h2>
        <p>Checking the invite…</p>
      </section>
    );
  }
  const info = invite.data;
  return (
    <section className="invite-card grid justify-items-start gap-4 mb-6 p-6 border border-[var(--border)] rounded-2xl bg-[var(--surface)]">
      <h2 className="text-[18px]">Team invite</h2>
      <p>
        You're invited to join <strong>{info.team}</strong> as {info.role === "editor" ? "an editor" : "a viewer"}.
      </p>
      {info.member ? <p className="section-lead text-[color:var(--text-muted)] text-[13.5px]">You're already a member of this team.</p> : null}
      {!info.member ? (
        <button className="btn btn-primary" type="button" disabled={pending} onClick={() => onAccept(token)}>
          {`Join ${info.team}`}
        </button>
      ) : null}
    </section>
  );
}