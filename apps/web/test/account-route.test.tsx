// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClient } from "../src/app/query-client.ts";
import { App } from "../src/app/App.tsx";
vi.mock("../src/features/docs/DocsPage.tsx", () => ({ DocsPage: () => <main>Documentation</main> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function Route() { const location = useLocation(); return <output aria-label="Route">{location.pathname}{location.search}{location.hash}</output>; }
it("opens the gated account alias in the regular navbar", async () => {
  const user = { id: "a", email: "a@example.test", name: "Ada", avatarUrl: null };
  const account = { user, plan: { id: "free", name: "Free", teamWorkspaces: false }, usage: { day: "2026-10-23", resetAt: Date.UTC(2026, 9, 24), newDiagrams: { used: 0, limit: 20, remaining: 20 }, savedEdits: { used: 0, limit: 1000, remaining: 1000 } }, storage: { diagrams: 0, sourceBytes: 0, diagramLimit: 200, sourceBytesPerDiagramLimit: 262144 } };
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    if (path === "/api/me") return Response.json({ cloud: true, google: true, user });
    if (path === "/api/account") return Response.json(account);
    if (path === "/api/teams") return Response.json({ teams: [] });
    if (path.startsWith("/api/diagrams")) return Response.json({ diagrams: [], role: "owner" });
    return Response.json({});
  }));
  vi.stubGlobal("scrollTo", vi.fn()); HTMLElement.prototype.scrollIntoView = vi.fn();
  const client = createQueryClient();
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/account.html?from=profile#account-settings-title"]}><App /><Route /></MemoryRouter></QueryClientProvider>);
  await screen.findByRole("heading", { name: "Profile & allowance" });
  expect(screen.getByLabelText("Route").textContent).toBe("/account?from=profile#account-settings-title");
  expect(document.querySelector(".workspace-shell")).toBeNull();
  const header = document.querySelector(".site-header");
  expect(header).not.toBeNull();
  const accountMenu = document.querySelector("#account-menu");
  expect(accountMenu).not.toBeNull();
  fireEvent.click(within(accountMenu as HTMLElement).getByRole("link", { name: "Workspace / Teams", hidden: true }));
  await screen.findByRole("heading", { name: "Team workspaces are a paid feature" });
  expect(document.querySelector(".site-header")).toBe(header);
  expect(document.querySelector(".workspace-shell")).toBeNull();
  fireEvent.click(within(accountMenu as HTMLElement).getByRole("link", { name: "My diagrams", hidden: true }));
  await screen.findByRole("heading", { name: "My diagrams" });
  expect(document.querySelector(".site-header")).toBe(header);
  expect(document.querySelector(".workspace-shell")).toBeNull();
  fireEvent.click(within(accountMenu as HTMLElement).getByRole("link", { name: "Account & allowance", hidden: true }));
  await screen.findByRole("heading", { name: "Profile & allowance" });
  expect(document.querySelector(".site-header")).toBe(header);
  expect(document.querySelector(".workspace-shell")).toBeNull();
  fireEvent.click(within(accountMenu as HTMLElement).getByRole("link", { name: "Docs", hidden: true }));
  await screen.findByText("Documentation");
  expect(document.querySelector(".site-header")).toBe(header);
  expect(document.querySelector(".workspace-shell")).toBeNull();
  client.clear();
});
it("does not fetch account data before signing in", async () => {
  const fetcher = vi.fn(async (_path: string) => Response.json({ cloud: true, google: true, user: null }));
  vi.stubGlobal("fetch", fetcher); vi.stubGlobal("scrollTo", vi.fn());
  const client = createQueryClient();
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/account"]}><App /></MemoryRouter></QueryClientProvider>);
  await screen.findByRole("heading", { name: "Sign in to see your account" });
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  expect(fetcher.mock.calls.every(([path]) => path === "/api/me")).toBe(true);
  client.clear();
});