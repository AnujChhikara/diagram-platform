// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { DiagramsPage } from "../src/features/diagrams/DiagramsPage.tsx";
import * as cloud from "../src/shared/cloud.ts";
import { keys } from "../src/app/keys.ts";
import { promptDialog, confirmDialog } from "../src/shared/confirm.ts";

vi.mock("../src/components/AuthGate.tsx", () => ({ AuthGate: ({ children }: { children: (user: { id: string }) => React.ReactNode }) => children({ id: "user-a" }) }));
vi.mock("../src/shared/cloud.ts", () => ({ listTeams: vi.fn(), listSummaries: vi.fn(), createRemote: vi.fn(), deleteRemote: vi.fn(), readRemote: vi.fn(), renameRemote: vi.fn(), shareRemote: vi.fn(), thumbUrl: () => "/thumb.svg" }));
vi.mock("../src/shared/confirm.ts", () => ({ promptDialog: vi.fn(), confirmDialog: vi.fn() }));
vi.mock("../src/shared/share-dialog.ts", () => ({ shareDialog: vi.fn() }));
vi.mock("../src/shared/ui.ts", () => ({ readStorage: (key: string, fallback: string) => JSON.parse(localStorage.getItem(key) ?? JSON.stringify(fallback)), writeStorage: (key: string, value: string) => localStorage.setItem(key, JSON.stringify(value)), toast: vi.fn() }));

const diagram: cloud.RemoteDiagram = { id: "d1", name: "one.dg", title: "One", kind: "flow", version: 1, size: 10, shared: false, updatedAt: 100 };
const team: cloud.Team = { id: "t1", space: "team-space", name: "Team", role: "owner", members: 2 };
function mount(path = "/diagrams", session?: { kind: "cloud"; user: cloud.Account; google: boolean; v1?: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  if (session) client.setQueryData(keys.session, session);
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><DiagramsPage /></MemoryRouter></QueryClientProvider>);
  return client;
}
beforeEach(() => {
  // jsdom does not implement scrolling used by Radix keyboard focus.
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.resetAllMocks(); localStorage.clear();
  vi.mocked(cloud.listTeams).mockResolvedValue([]);
  vi.mocked(cloud.listSummaries).mockResolvedValue({ diagrams: [diagram], role: "owner" });
  vi.mocked(cloud.readRemote).mockResolvedValue({ source: "flow: A -> B" } as Awaited<ReturnType<typeof cloud.readRemote>>);
  vi.mocked(cloud.renameRemote).mockResolvedValue({ ...diagram, name: "renamed.dg", updated: ["renamed.dg"] });
  vi.mocked(promptDialog).mockResolvedValue("renamed");
  vi.mocked(confirmDialog).mockResolvedValue(true);
});
afterEach(cleanup);

describe("diagram library", () => {
  it.each(["Rename or move…", "Duplicate", "Delete…"])("keeps the menu alive through pointerdown for %s", async (action) => {
    mount();
    fireEvent.keyDown(await screen.findByRole("button", { name: "More actions for one.dg" }), { key: "ArrowDown" });
    const button = await screen.findByRole("menuitem", { name: action });
    fireEvent.pointerDown(button);
    fireEvent.click(button);
    if (action === "Rename or move…") await waitFor(() => expect(cloud.renameRemote).toHaveBeenCalledWith("d1", "renamed.dg"));
    if (action === "Duplicate") await waitFor(() => expect(cloud.createRemote).toHaveBeenCalledWith("one-copy.dg", "flow: A -> B", undefined));
    if (action === "Delete…") await waitFor(() => expect(cloud.deleteRemote).toHaveBeenCalledWith("d1"));
  });
  it.each(["Duplicate", "Delete…"])("invalidates account allowance and storage after %s", async (action) => {
    const client = mount(); client.setQueryData(keys.private.account("user-a"), { cached: true });
    fireEvent.keyDown(await screen.findByRole("button", { name: "More actions for one.dg" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: action }));
    await waitFor(() => expect(client.getQueryState(keys.private.account("user-a"))?.isInvalidated).toBe(true));
  });
  it("dismisses the menu outside and with Escape", async () => {
    mount();
    const more = await screen.findByRole("button", { name: "More actions for one.dg" });
    fireEvent.keyDown(more, { key: "ArrowDown" });
    await screen.findByRole("menuitem", { name: "Duplicate" });
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Duplicate" })).toBeNull());
    fireEvent.keyDown(more, { key: "ArrowDown" });
    await screen.findByRole("menuitem", { name: "Duplicate" });
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Duplicate" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Duplicate" })).toBeNull());
  });
  it("keeps an empty viewer workspace read only", async () => {
    vi.mocked(cloud.listTeams).mockResolvedValue([{ ...team, role: "viewer" }]);
    vi.mocked(cloud.listSummaries).mockResolvedValue({ diagrams: [], role: "viewer" });
    mount("/diagrams?space=team-space");
    await screen.findByText("No diagrams yet");
    expect(screen.queryByRole("link", { name: "New diagram" })).toBeNull();
  });
  it("fails closed when workspace membership cannot load", async () => {
    vi.mocked(cloud.listTeams).mockRejectedValue(new Error("Membership unavailable"));
    mount("/diagrams?space=team-space");
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("Membership unavailable"));
    expect(cloud.listSummaries).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "New diagram" })).toBeNull();
  });
  it("filters by title and folder while retaining recent/name sort", async () => {
    vi.mocked(cloud.listSummaries).mockResolvedValue({ diagrams: [diagram, { ...diagram, id: "d2", name: "billing/two.dg", title: "Invoice", updatedAt: 200 }], role: "owner" });
    mount();
    await screen.findByText("Invoice");
    let cards = document.querySelectorAll(".card-name");
    expect(cards[0]?.textContent).toBe("billing/two.dg");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Sort" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Name" }));
    expect(JSON.parse(localStorage.getItem("dg:dashboard-sort")!)).toBe("name");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Invoice" } });
    expect(screen.queryByText("One")).toBeNull();
    expect(screen.getByText("Invoice")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "No folder 1" }));
    expect(screen.queryByText("Invoice")).toBeNull();
    expect(screen.getByText("One")).toBeTruthy();
  });
  it("validates a remembered workspace before requesting diagrams", async () => {
    localStorage.setItem("dg:space", JSON.stringify("other-account-space"));
    let resolveTeams!: (teams: cloud.Team[]) => void;
    vi.mocked(cloud.listTeams).mockReturnValue(new Promise((resolve) => { resolveTeams = resolve; }));
    mount();
    expect(cloud.listSummaries).not.toHaveBeenCalled();
    resolveTeams([team]);
    await screen.findByText("One");
    expect(cloud.listSummaries).toHaveBeenCalledWith(undefined, expect.any(AbortSignal));
    expect(JSON.parse(localStorage.getItem("dg:space")!)).toBe("");
  });
  it("hides create and card write actions in viewer workspaces", async () => {
    vi.mocked(cloud.listTeams).mockResolvedValue([{ ...team, role: "viewer" }]);
    vi.mocked(cloud.listSummaries).mockResolvedValue({ diagrams: [diagram], role: "viewer" });
    mount("/diagrams?space=team-space");
    await screen.findByText("One");
    expect(screen.queryByRole("link", { name: "New diagram" })).toBeNull();
    expect(screen.queryByRole("button", { name: "More actions for one.dg" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Share one.dg" })).toBeNull();
  });
  it("shows a recoverable list error instead of an empty library", async () => {
    vi.mocked(cloud.listSummaries).mockRejectedValue(new Error("Service unavailable"));
    mount();
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("Service unavailable"));
    expect(screen.queryByText("No diagrams yet")).toBeNull();
    vi.mocked(cloud.listSummaries).mockResolvedValue({ diagrams: [diagram], role: "owner" });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("One");
  });
  it("preserves the selected workspace in the empty-library create link", async () => {
    vi.mocked(cloud.listTeams).mockResolvedValue([team]);
    vi.mocked(cloud.listSummaries).mockResolvedValue({ diagrams: [], role: "owner" });
    mount("/diagrams?space=team-space");
    await screen.findByText("No diagrams yet");
    expect(screen.getAllByRole("link", { name: "New diagram" }).every((link) => link.getAttribute("href") === "/editor?new=1&space=team-space")).toBe(true);
  });
  it("defaults to the compact list view", async () => {
    mount();
    await screen.findByText("One");
    expect(screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Grid" }).getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector("ul")?.classList.contains("diagram-list")).toBe(true);
  });
  it("shows the publishing action beside View only when v1 is enabled", async () => {
    const user = { id: "user-a", email: "a@example.test", name: "A", avatarUrl: null };
    mount("/diagrams", { kind: "cloud", user, google: true, v1: true });
    await screen.findByText("One");
    expect(screen.getByRole("link", { name: "View" }).getAttribute("href")).toBe("/view/d1");
    expect(screen.getByRole("link", { name: "Publishing" }).getAttribute("href")).toBe("/diagrams/d1/publishing");
  });
});
