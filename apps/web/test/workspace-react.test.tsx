// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { WorkspaceLayout } from "../src/components/WorkspaceLayout.tsx";
import * as cloud from "../src/shared/cloud.ts";

vi.mock("../src/app/session.ts", () => ({
  useSessionState: () => ({ status: "signed-in", user: { id: "user-a", email: "a@example.test", name: "Ada", avatarUrl: null }, google: true }),
}));
vi.mock("../src/shared/cloud.ts", () => ({ listTeams: vi.fn() }));
vi.mock("../src/components/AccountSlot.tsx", () => ({ AccountSlot: () => <button>Account</button>, ThemeToggle: () => <button>Theme</button> }));
vi.mock("../src/shared/ui.ts", () => ({
  readStorage: (key: string, fallback: unknown) => JSON.parse(localStorage.getItem(key) ?? JSON.stringify(fallback)),
  writeStorage: (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value)),
  toast: vi.fn(),
}));

const team = { id: "t1", space: "team-space", name: "Team", role: "owner" as const, members: 2 };
const viewerTeam = { ...team, role: "viewer" as const };

function mount(path = "/diagrams", teams: unknown = [team]) {
  vi.mocked(cloud.listTeams).mockResolvedValue(teams as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <WorkspaceLayout />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...render(view()), client, view };
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("workspace layout navigation", () => {
  it("attaches navRef so inside clicks do not close the drawer", async () => {
    mount("/diagrams", []);
    const toggle = screen.getByRole("button", { name: "Open workspace navigation" });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const sidebar = document.getElementById("workspace-sidebar")!;
    const inside = within(sidebar).getByRole("link", { name: "Templates" });
    fireEvent.pointerDown(inside);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.pointerDown(document.body);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes on Escape and restores focus to the toggle", async () => {
    mount("/diagrams", []);
    const toggle = screen.getByRole("button", { name: "Open workspace navigation" });
    fireEvent.click(toggle);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  it("marks the off-screen mobile sidebar inert when closed", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    mount("/diagrams", []);
    const sidebar = document.getElementById("workspace-sidebar");
    expect(sidebar?.hasAttribute("inert")).toBe(true);
  });

  it("persists a valid selected space and keeps the current route", async () => {
    mount("/diagrams");
    await screen.findByRole("option", { name: "Team" });
    const select = screen.getByRole("combobox", { name: "Workspace" });
    fireEvent.change(select, { target: { value: "team-space" } });
    await waitFor(() => expect(JSON.parse(localStorage.getItem("dg:space")!)).toBe("team-space"));
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Diagrams" }).some((link) => link.getAttribute("href") === "/diagrams?space=team-space")).toBe(true));
  });

  it("clears an unvalidated stored space", async () => {
    localStorage.setItem("dg:space", JSON.stringify("other-space"));
    mount("/diagrams?space=other-space");
    await waitFor(() => expect(JSON.parse(localStorage.getItem("dg:space")!)).toBe(""));
  });

  it("includes the selected space in member, settings, search and new diagram actions", async () => {
    mount("/diagrams?space=team-space");
    await screen.findByRole("option", { name: "Team" });
    expect(screen.getAllByRole("link", { name: "Members" })[0]?.getAttribute("href")).toBe("/teams?space=team-space");
    expect(screen.getAllByRole("link", { name: "Settings" }).some((link) => link.getAttribute("href") === "/account?space=team-space")).toBe(true);
    expect(screen.getByLabelText("New diagram").getAttribute("href")).toBe("/editor?new=1&space=team-space");
  });

  it("respects viewer readonly in the mobile new diagram action", async () => {
    mount("/diagrams?space=team-space", [viewerTeam]);
    await screen.findByRole("option", { name: /Team/ });
    expect(screen.queryByRole("link", { name: "New diagram" })).toBeNull();
    expect(screen.getByRole("button", { name: "New diagram" })).toBeTruthy();
  });

  it("shows the reference hero only on the library page", async () => {
    const { unmount } = mount("/diagrams", []);
    expect(document.querySelector(".workspace-banner")).toBeTruthy();
    unmount();
    mount("/teams", []);
    expect(document.querySelector(".workspace-banner")).toBeNull();
  });
});