// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { TeamsPage } from "../src/features/teams/TeamsPage.tsx";
import * as cloud from "../src/shared/cloud.ts";
import { keys } from "../src/app/keys.ts";
import type { AccountSummary } from "../src/shared/account-api.ts";

let accountId = "user-a";
vi.mock("../src/components/AuthGate.tsx", () => ({ AuthGate: ({ children }: { children: (user: { id: string }) => React.ReactNode }) => children({ id: accountId }) }));
vi.mock("../src/shared/cloud.ts", () => ({ listTeams: vi.fn(), listMembers: vi.fn(), listInvites: vi.fn(), createTeam: vi.fn(), deleteTeam: vi.fn(), renameTeam: vi.fn(), createInvite: vi.fn(), revokeInvite: vi.fn(), describeInvite: vi.fn(), acceptInvite: vi.fn(), removeMember: vi.fn(), setMemberRole: vi.fn() }));
vi.mock("../src/shared/confirm.ts", () => ({ promptDialog: vi.fn(), confirmDialog: vi.fn().mockResolvedValue(true) }));
vi.mock("../src/shared/ui.ts", () => ({ toast: vi.fn() }));
const team: cloud.Team = { id: "t1", space: "space1", name: "First team", role: "owner", members: 2 };
const second: cloud.Team = { ...team, id: "t2", space: "space2", name: "Second team" };
function makeAccountSummary(userId: string): AccountSummary {
  return {
    user: { id: userId, email: `${userId}@example.com`, name: userId, avatarUrl: null },
    plan: { id: "contact", name: "Contact", teamWorkspaces: true },
    usage: {
      day: "2026-10-25",
      resetAt: Date.UTC(2026, 9, 26),
      newDiagrams: { used: 0, limit: 20, remaining: 20 },
      savedEdits: { used: 0, limit: 1000, remaining: 1000 },
    },
    storage: {
      diagrams: 0,
      sourceBytes: 0,
      diagramLimit: 500,
      sourceBytesPerDiagramLimit: 262144,
    },
  };
}
function mount(path = "/teams", client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  client.setQueryData(keys.private.account("user-a"), makeAccountSummary("user-a"));
  client.setQueryData(keys.private.account("user-b"), makeAccountSummary("user-b"));
  const view = () => <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><TeamsPage /></MemoryRouter></QueryClientProvider>;
  return { ...render(view()), view, client };
}
beforeEach(() => {
  vi.clearAllMocks(); accountId = "user-a";
  vi.mocked(cloud.listTeams).mockResolvedValue([team, second]);
  vi.mocked(cloud.listMembers).mockResolvedValue([]);
  vi.mocked(cloud.listInvites).mockResolvedValue([]);
  vi.mocked(cloud.createInvite).mockResolvedValue({ id: "i1", role: "editor", createdAt: 1, expiresAt: 10, url: "https://example.test/secret-invite" });
  vi.mocked(cloud.removeMember).mockResolvedValue(undefined);
  vi.mocked(cloud.describeInvite).mockResolvedValue({ team: "Invitation team", role: "editor", expiresAt: 10, member: false });
});
afterEach(cleanup);
describe("team management", () => {
  it("shows loading rather than an empty account while teams load", () => {
    vi.mocked(cloud.listTeams).mockReturnValue(new Promise(() => {}));
    mount();
    expect(screen.queryByText(/No teams yet/)).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });
  it("reports membership errors with a working retry", async () => {
    vi.mocked(cloud.listTeams).mockRejectedValue(new Error("Teams unavailable"));
    mount();
    expect((await screen.findByRole("alert")).textContent).toContain("Teams unavailable");
    vi.mocked(cloud.listTeams).mockResolvedValue([team]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: team.name });
  });
  it("fetches only member data for nonowners", async () => {
    vi.mocked(cloud.listTeams).mockResolvedValue([{ ...team, role: "viewer" }]);
    mount("/teams?team=t1");
    await screen.findByRole("heading", { name: team.name });
    await waitFor(() => expect(cloud.listMembers).toHaveBeenCalled());
    expect(cloud.listInvites).not.toHaveBeenCalled();
  });
  it("reports member load failures with retry", async () => {
    vi.mocked(cloud.listMembers).mockRejectedValue(new Error("Members unavailable"));
    mount("/teams?team=t1");
    expect((await screen.findByRole("alert")).textContent).toContain("Members unavailable");
    vi.mocked(cloud.listMembers).mockResolvedValue([{ userId: "u2", email: "member@example.test", name: "Member", avatarUrl: null, role: "editor", joinedAt: 1 }]);
    fireEvent.click(screen.getByRole("button", { name: "Retry members" }));
    await screen.findByText("member@example.test");
  });
  it("never requests members for a team absent from this account", async () => {
    mount("/teams?team=other-account-team");
    await screen.findByRole("heading", { name: team.name });
    await waitFor(() => expect(cloud.listMembers).toHaveBeenCalled());
    expect(vi.mocked(cloud.listMembers).mock.calls.every(([id]) => id === "t1")).toBe(true);
  });
  it("refreshes teams after leaving so revoked access disappears", async () => {
    const { client } = mount("/teams?team=t1");
    await screen.findByRole("heading", { name: team.name });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(screen.getByRole("button", { name: "Leave team" }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.private.teams("user-a") }));
  });
  it("clears a newly made link when the selected team changes", async () => {
    mount("/teams?team=t1");
    fireEvent.click(await screen.findByRole("button", { name: "Create invite link" }));
    await screen.findByRole("textbox", { name: "Invite link" });
    fireEvent.click(screen.getByRole("button", { name: /Second team/ }));
    expect(screen.queryByRole("textbox", { name: "Invite link" })).toBeNull();
  });
  it("does not show an invite response that finishes after switching teams", async () => {
    let resolveInvite!: (invite: Awaited<ReturnType<typeof cloud.createInvite>>) => void;
    vi.mocked(cloud.createInvite).mockReturnValue(new Promise((resolve) => { resolveInvite = resolve; }));
    const { client } = mount("/teams?team=t1");
    const invalidate = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(await screen.findByRole("button", { name: "Create invite link" }));
    fireEvent.click(screen.getByRole("button", { name: /Second team/ }));
    resolveInvite({ id: "i1", role: "editor", createdAt: 1, expiresAt: 10, url: "https://example.test/old-team-secret" });
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.private.invites("user-a", "t1") }));
    expect(screen.queryByRole("textbox", { name: "Invite link" })).toBeNull();
  });
  it("scopes invite membership information to the current account", async () => {
    const { rerender, view } = mount("/teams?invite=token");
    await screen.findByRole("button", { name: "Join Invitation team" });
    accountId = "user-b";
    vi.mocked(cloud.describeInvite).mockResolvedValue({ team: "Invitation team", role: "editor", expiresAt: 10, member: true });
    rerender(view());
    await screen.findByText("You're already a member of this team.");
    expect(screen.queryByRole("button", { name: "Join Invitation team" })).toBeNull();
  });
});
