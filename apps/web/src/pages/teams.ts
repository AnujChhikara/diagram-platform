import { initAccount } from "../shared/account.ts";
import {
  acceptInvite,
  cloudStatus,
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
  signInUrl,
  type Account,
  type Member,
  type Role,
  type Team,
  type TeamInvite,
} from "../shared/cloud.ts";
import { confirmDialog, promptDialog } from "../shared/confirm.ts";
import { initThemeToggle } from "../shared/theme.ts";
import { timeAgo } from "../shared/time.ts";
import { toast } from "../shared/ui.ts";
import { rememberSpace } from "../shared/workspace.ts";

initThemeToggle();
void initAccount();

const ROLE_LABEL: Record<Role, string> = { owner: "Owner", editor: "Editor", viewer: "Viewer" };
const ROLE_SENTENCE: Record<Role, string> = {
  owner: "You're an owner: you can manage members and the team.",
  editor: "You're an editor: you can create and edit diagrams.",
  viewer: "You're a viewer: you can look but not change anything.",
};

const inviteCard = document.querySelector<HTMLElement>(".invite-card")!;
const gate = document.querySelector<HTMLElement>(".teams-gate")!;
const layout = document.querySelector<HTMLElement>(".teams-layout")!;
const list = document.querySelector<HTMLUListElement>(".team-list")!;
const detail = document.querySelector<HTMLElement>(".team-detail")!;
const createForm = document.querySelector<HTMLFormElement>(".team-create")!;

let me: Account | null = null;
let teams: Team[] = [];
let selected: string | undefined = new URLSearchParams(location.search).get("team") ?? undefined;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function failed(error: unknown, fallback: string): void {
  toast(error instanceof Error ? error.message : fallback, "error");
}

function select(id: string | undefined): void {
  selected = id;
  const url = new URL(location.href);
  if (id) url.searchParams.set("team", id);
  else url.searchParams.delete("team");
  url.searchParams.delete("invite");
  history.replaceState(null, "", url);
  renderList();
  void renderDetail();
}

function renderList(): void {
  list.replaceChildren(
    ...teams.map((team) => {
      const button = element("button", { type: "button", className: "team-item" }, element("strong", { textContent: team.name }), element("span", { textContent: `${ROLE_LABEL[team.role]} · ${team.members} member${team.members === 1 ? "" : "s"}` }));
      button.setAttribute("aria-current", String(team.id === selected));
      button.addEventListener("click", () => select(team.id));
      return element("li", {}, button);
    }),
  );
  if (teams.length === 0) list.append(element("li", { className: "team-empty", textContent: "No teams yet. Create one, or open an invite link someone sent you." }));
}

function initials(member: Member): string {
  return (member.name ?? member.email)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

function memberRow(team: Team, member: Member): HTMLLIElement {
  const owner = team.role === "owner";
  const self = member.userId === me?.id;
  const avatar = element("span", { className: "avatar", textContent: initials(member) });
  const who = element("div", { className: "member-who" }, element("strong", { textContent: `${member.name ?? member.email}${self ? " (you)" : ""}` }), element("span", { textContent: member.email }));
  const row = element("li", { className: "member-row" }, avatar, who);
  if (owner) {
    const role = element("select", { className: "select member-role" });
    role.setAttribute("aria-label", `Role for ${member.email}`);
    for (const value of ["owner", "editor", "viewer"] as Role[]) role.append(new Option(ROLE_LABEL[value], value, false, value === member.role));
    role.addEventListener("change", async () => {
      try {
        await setMemberRole(team.id, member.userId, role.value as Role);
        toast(`${member.name ?? member.email} is now ${ROLE_LABEL[role.value as Role].toLowerCase()}`);
        await refresh();
      } catch (error) {
        failed(error, "Could not change the role");
        role.value = member.role;
      }
    });
    row.append(role);
    if (!self) {
      const remove = element("button", { type: "button", className: "btn btn-ghost member-remove", textContent: "Remove" });
      remove.addEventListener("click", async () => {
        const sure = await confirmDialog({ title: `Remove ${member.name ?? member.email}?`, message: "They lose access to this team's diagrams straight away.", action: "Remove", danger: true });
        if (!sure) return;
        try {
          await removeMember(team.id, member.userId);
          await refresh();
        } catch (error) {
          failed(error, "Could not remove them");
        }
      });
      row.append(remove);
    }
  } else {
    row.append(element("span", { className: "pill", textContent: ROLE_LABEL[member.role] }));
  }
  return row;
}

function linkField(url: string): HTMLElement {
  const field = element("input", { type: "text", readOnly: true, value: url, className: "share-url" });
  field.setAttribute("aria-label", "Invite link");
  field.addEventListener("focus", () => field.select());
  const copy = element("button", { type: "button", className: "btn btn-primary", textContent: "Copy" });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = "Copied";
    } catch {
      field.focus();
      copy.textContent = "Press ⌘C";
    }
  });
  return element("div", { className: "share-row" }, field, copy);
}

function inviteSection(team: Team, invites: TeamInvite[], fresh?: string): HTMLElement {
  const role = element("select", { className: "select" });
  role.setAttribute("aria-label", "Role for people who join with the link");
  role.append(new Option("Editor", "editor", true, true), new Option("Viewer", "viewer"));
  const create = element("button", { type: "button", className: "btn", textContent: "Create invite link" });
  create.addEventListener("click", async () => {
    try {
      const invite = await createInvite(team.id, role.value as Role);
      await renderDetail(invite.url);
    } catch (error) {
      failed(error, "Could not create the link");
    }
  });
  const section = element(
    "section",
    { className: "team-section" },
    element("h3", { textContent: "Invite people" }),
    element("p", { className: "section-lead", textContent: "Anyone with the link can join with the role you pick, for 7 days. Send it to them directly." }),
    element("div", { className: "invite-create" }, role, create),
  );
  if (fresh) section.append(element("div", { className: "token-reveal" }, element("p", { textContent: "New invite link. Copy it now; it isn't shown again." }), linkField(fresh)));
  if (invites.length > 0) {
    const rows = invites.map((invite) => {
      const revoke = element("button", { type: "button", className: "btn btn-ghost", textContent: "Revoke" });
      revoke.addEventListener("click", async () => {
        try {
          await revokeInvite(team.id, invite.id);
          await renderDetail();
        } catch (error) {
          failed(error, "Could not revoke the link");
        }
      });
      return element("li", { className: "invite-row" }, element("span", { textContent: `${ROLE_LABEL[invite.role]} link · made ${timeAgo(invite.createdAt)} · expires ${new Date(invite.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` }), revoke);
    });
    section.append(element("ul", { className: "invite-list" }, ...rows));
  }
  return section;
}

function dangerSection(team: Team): HTMLElement {
  const leave = element("button", { type: "button", className: "btn", textContent: "Leave team" });
  leave.addEventListener("click", async () => {
    const sure = await confirmDialog({ title: `Leave ${team.name}?`, message: "You lose access to its diagrams until someone invites you again.", action: "Leave", danger: true });
    if (!sure || !me) return;
    try {
      await removeMember(team.id, me.id);
      selected = undefined;
      await refresh();
      toast(`You left ${team.name}`);
    } catch (error) {
      failed(error, "Could not leave");
    }
  });
  const buttons: HTMLElement[] = [leave];
  if (team.role === "owner") {
    const remove = element("button", { type: "button", className: "btn btn-danger", textContent: "Delete team" });
    remove.addEventListener("click", async () => {
      const sure = await confirmDialog({ title: `Delete ${team.name}?`, message: "The team and every diagram in it are deleted for everyone, with their history and share links. This can't be undone.", action: "Delete team", danger: true });
      if (!sure) return;
      try {
        await deleteTeam(team.id);
        selected = undefined;
        await refresh();
        toast(`Deleted ${team.name}`);
      } catch (error) {
        failed(error, "Could not delete the team");
      }
    });
    buttons.push(remove);
  }
  return element("section", { className: "team-section team-danger" }, element("h3", { textContent: "Leave or delete" }), element("div", { className: "danger-actions" }, ...buttons));
}

async function renderDetail(freshInvite?: string): Promise<void> {
  const team = teams.find((item) => item.id === selected);
  if (!team) {
    detail.replaceChildren(element("div", { className: "detail-empty" }, element("p", { textContent: teams.length ? "Pick a team to see its members and invite links." : "Create your first team on the left." })));
    return;
  }
  const open = element("a", { className: "btn btn-primary", href: "/diagrams.html", textContent: "Open workspace" });
  open.addEventListener("click", () => rememberSpace(team.space));
  const title = element("div", { className: "detail-title" }, element("div", {}, element("h2", { textContent: team.name }), element("p", { textContent: ROLE_SENTENCE[team.role] })));
  const actions = element("div", { className: "detail-actions" }, open);
  if (team.role === "owner") {
    const rename = element("button", { type: "button", className: "btn", textContent: "Rename" });
    rename.addEventListener("click", async () => {
      const name = await promptDialog({ title: "Rename team", label: "Name", value: team.name, action: "Rename" });
      if (!name || name === team.name) return;
      try {
        await renameTeam(team.id, name);
        await refresh();
      } catch (error) {
        failed(error, "Could not rename");
      }
    });
    actions.prepend(rename);
  }
  title.append(actions);
  try {
    const members = await listMembers(team.id);
    const parts: HTMLElement[] = [title, element("section", { className: "team-section" }, element("h3", { textContent: `Members (${members.length})` }), element("ul", { className: "member-list" }, ...members.map((member) => memberRow(team, member))))];
    if (team.role === "owner") parts.push(inviteSection(team, await listInvites(team.id), freshInvite));
    parts.push(dangerSection(team));
    detail.replaceChildren(...parts);
  } catch (error) {
    failed(error, "Could not load the team");
  }
}

async function refresh(): Promise<void> {
  teams = await listTeams();
  if (selected && !teams.some((team) => team.id === selected)) selected = undefined;
  selected ??= teams[0]?.id;
  renderList();
  await renderDetail();
}

async function showInvite(token: string): Promise<void> {
  try {
    const invite = await describeInvite(token);
    const text = element("p", {}, "You're invited to join ", element("strong", { textContent: invite.team }), ` as ${invite.role === "editor" ? "an editor" : "a viewer"}.`);
    const card: Node[] = [element("h2", { textContent: "Team invite" }), text];
    if (!me) {
      card.push(element("a", { className: "btn btn-primary", href: signInUrl(), textContent: "Sign in to accept" }));
    } else if (invite.member) {
      card.push(element("p", { className: "section-lead", textContent: "You're already a member of this team." }));
    } else {
      const accept = element("button", { type: "button", className: "btn btn-primary", textContent: `Join ${invite.team}` });
      accept.addEventListener("click", async () => {
        accept.disabled = true;
        try {
          const team = await acceptInvite(token);
          inviteCard.hidden = true;
          await refresh();
          select(team.id);
          toast(`Welcome to ${team.name}`);
        } catch (error) {
          failed(error, "Could not join");
          accept.disabled = false;
        }
      });
      card.push(accept);
    }
    inviteCard.replaceChildren(...card);
  } catch (error) {
    inviteCard.replaceChildren(element("h2", { textContent: "Team invite" }), element("p", { textContent: error instanceof Error ? error.message : "This invite link doesn't work." }));
  }
  inviteCard.hidden = false;
}

async function start(): Promise<void> {
  const status = await cloudStatus();
  me = status.user;
  const invite = new URLSearchParams(location.search).get("invite");
  if (invite) await showInvite(invite);
  if (!status.available) {
    gate.replaceChildren(element("p", { textContent: "Teams need the cloud version of dg. Run pnpm dev:cloud to try them." }));
    gate.hidden = false;
    return;
  }
  if (!me) {
    gate.replaceChildren(element("p", { textContent: "Sign in to create a team or see the teams you're in." }), element("a", { className: "btn btn-primary", href: signInUrl(), textContent: "Sign in" }));
    gate.hidden = false;
    return;
  }
  createForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = createForm.querySelector<HTMLInputElement>("input")!;
    try {
      const team = await createTeam(input.value);
      input.value = "";
      await refresh();
      select(team.id);
      toast(`Created ${team.name}`);
    } catch (error) {
      failed(error, "Could not create the team");
    }
  });
  layout.hidden = false;
  await refresh();
}

void start();
