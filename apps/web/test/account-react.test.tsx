// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountPage } from "../src/features/account/AccountPage.tsx";
import type { SessionState } from "../src/app/session.ts";
import { keys } from "../src/app/keys.ts";
let identity = "a";
vi.mock("../src/app/session.ts", () => ({
  useSessionState: (): SessionState => ({ status: "signed-in", user: { id: identity, email: `${identity}@example.test`, name: "Ada", avatarUrl: null }, google: true }),
  useRetrySession: () => vi.fn(), useSignOut: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
}));
const resetAt = Date.UTC(2026, 9, 24);
const makeSnapshot = (id = "a", used = 3) => ({
  user: { id, email: `${id}@example.test`, name: id === "a" ? "Ada" : "Bea", avatarUrl: null }, plan: { id: "free", name: "Free" },
  usage: { day: "2026-10-23", resetAt, newDiagrams: { used, limit: 20, remaining: Math.max(0, 20 - used) }, savedEdits: { used: 42, limit: 1000, remaining: 958 } },
  storage: { diagrams: 5, sourceBytes: 2048, diagramLimit: 200, sourceBytesPerDiagramLimit: 262144 },
});
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = () => <QueryClientProvider client={client}><MemoryRouter><AccountPage /></MemoryRouter></QueryClientProvider>;
  return { ...render(view()), view, client };
}
beforeEach(() => { identity = "a"; vi.setSystemTime(resetAt - 60_000); vi.stubGlobal("fetch", vi.fn(async () => Response.json(makeSnapshot()))); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("account dashboard", () => {
  it("shows actual profile, plan, separate available counts, storage and reset convention", async () => {
    mount();
    await screen.findByText("a@example.test");
    expect(screen.getByText("Free")).toBeTruthy();
    expect(screen.getByText("17 available")).toBeTruthy(); expect(screen.getByText("958 available")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "New diagrams used today" }).getAttribute("value")).toBe("3");
    expect(screen.getByRole("progressbar", { name: "Saved edits used today" }).getAttribute("max")).toBe("1000");
    expect(document.querySelector("time")?.dateTime).toBe(new Date(resetAt).toISOString());
    expect(screen.getByText(/midnight UTC/)).toBeTruthy(); expect(screen.getByText("2 KiB")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Manage teams" }).getAttribute("href")).toBe("/teams");
    expect(screen.getByRole("link", { name: "Manage access tokens" }).getAttribute("href")).toBe("/agents");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });
  it("shows the server-provided total source-storage cap", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ ...makeSnapshot(), storage: { ...makeSnapshot().storage, sourceBytesLimit: 16 * 1024 ** 2 } }));
    mount(); await screen.findByText("2 KiB");
    expect(screen.getByText("of 16 MiB")).toBeTruthy();
  });
  it("does not invent balances while loading", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {})); mount();
    expect(screen.getByRole("status").textContent).toContain("Loading"); expect(screen.queryByText(/available/)).toBeNull();
  });
  it("shows retry on failure, including failed refreshes of cached data", async () => {
    const fetcher = vi.fn(async () => Response.json(makeSnapshot())); vi.stubGlobal("fetch", fetcher);
    const { client } = mount(); await screen.findByText("17 available");
    fetcher.mockRejectedValueOnce(new Error("Offline"));
    await act(async () => { await client.invalidateQueries({ queryKey: keys.private.account("a") }); });
    expect((await screen.findByRole("alert")).textContent).toContain("Offline"); expect(screen.queryByText("17 available")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" })); await screen.findByText("17 available");
  });
  it("never displays a previous account snapshot after switching accounts", async () => {
    const { rerender, view } = mount(); await screen.findByText("a@example.test");
    identity = "b"; vi.stubGlobal("fetch", () => new Promise(() => {})); rerender(view());
    expect(screen.queryByText("a@example.test")).toBeNull(); expect(screen.queryByText("17 available")).toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();
  });
  it("rejects a response for a different signed-in identity", async () => {
    vi.stubGlobal("fetch", async () => Response.json(makeSnapshot("b"))); mount();
    expect((await screen.findByRole("alert")).textContent).toMatch(/account changed/i);
    expect(screen.queryByText("b@example.test")).toBeNull();
  });
  it("clearly explains exhausted allowance without suggesting payment", async () => {
    vi.stubGlobal("fetch", async () => Response.json(makeSnapshot("a", 20))); mount();
    await screen.findByText("0 available"); expect(screen.getByText(/New diagram allowance reached/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /upgrade|buy|checkout/i })).toBeNull();
  });
  it("refreshes on focus and ignores hidden visibility changes", async () => {
    const fetcher = vi.fn(async () => Response.json(makeSnapshot())); vi.stubGlobal("fetch", fetcher);
    mount(); await screen.findByText("17 available");
    fireEvent(window, new Event("focus")); await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange")); expect(fetcher).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });
  it("hides yesterday's balances if a reset refresh still returns an old snapshot", async () => {
    vi.useFakeTimers(); vi.setSystemTime(resetAt - 1000);
    mount(); await act(async () => { await vi.advanceTimersByTimeAsync(20); });
    expect(screen.getByText("17 available")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(screen.queryByText("17 available")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("today's allowance");
  });
  it("uses the shared appearance setting", async () => {
    const meta = document.createElement("meta"); meta.name = "color-scheme"; meta.content = "light"; document.head.append(meta);
    try {
      mount(); await screen.findByText("Light theme on this device");
      fireEvent.click(screen.getByRole("button", { name: /Switch to dark theme/ }));
      expect(screen.getByText("Dark theme on this device")).toBeTruthy();
      expect(localStorage.getItem("color-scheme")).toBe("dark");
    } finally { meta.remove(); localStorage.removeItem("color-scheme"); }
  });
  it("cancels the old account request on identity changes", async () => {
    let oldSignal: AbortSignal | undefined;
    vi.stubGlobal("fetch", (_path: string, init: RequestInit) => { oldSignal ??= init.signal as AbortSignal; return new Promise(() => {}); });
    const { rerender, view } = mount();
    expect(oldSignal?.aborted).toBe(false);
    identity = "b"; rerender(view());
    expect(oldSignal?.aborted).toBe(true);
  });
  it("refreshes at midnight and clears its timer when leaving", async () => {
    vi.useFakeTimers(); vi.setSystemTime(resetAt - 1000);
    const fetcher = vi.fn(async () => Response.json(makeSnapshot())); vi.stubGlobal("fetch", fetcher);
    const { unmount } = mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(20); });
    expect(screen.getByText("17 available")).toBeTruthy();
    fetcher.mockImplementation(async () => Response.json({ ...makeSnapshot("a", 0), usage: { ...makeSnapshot("a", 0).usage, day: "2026-10-24", resetAt: resetAt + 86_400_000 } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(fetcher).toHaveBeenCalledTimes(2); expect(screen.getByText("20 available")).toBeTruthy();
    unmount(); await act(async () => { await vi.advanceTimersByTimeAsync(86_400_000); });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
