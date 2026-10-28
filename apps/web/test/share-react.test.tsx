// @vitest-environment jsdom
import React, { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { SharePage } from "../src/features/share/SharePage.tsx";
import * as cloud from "../src/shared/cloud.ts";
import type { SessionState } from "../src/app/session.ts";
import { keys } from "../src/app/keys.ts";
import { toast } from "../src/shared/ui.ts";
let session: SessionState = { status: "signed-in", user: { id: "a", email: "a@example.test", name: "A", avatarUrl: null }, google: true };
vi.mock("../src/app/session.ts", () => ({ useSessionState: () => session }));
vi.mock("../src/shared/cloud.ts", () => ({ sharedDiagram: vi.fn(), copyShared: vi.fn() }));
vi.mock("../src/shared/journey.ts", () => ({ trackDiagramCreated: vi.fn() }));
import { trackDiagramCreated } from "../src/shared/journey.ts";
vi.mock("../src/shared/ui.ts", () => ({ toast: vi.fn() }));
vi.mock("../src/shared/dg-language.ts", () => ({ highlightToHtml: (source: string) => source }));
const info: cloud.SharedDiagram = { name: "one.dg", title: "One", kind: "flow", updatedAt: 1, source: "flow", owned: false, image: "/s/first.svg", png: "/s/first.png" };
function Location() { const location = useLocation(); return <output aria-label="Route">{location.pathname}{location.search}</output>; }
function mount(path = "/s/first", strict = false, client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  const view = () => <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Link to="/docs">Docs</Link><Link to="/s/second?copy=1">Second share</Link><Location /><Routes><Route path="/s/:token" element={<SharePage />} /><Route path="*" element={<p>Other page</p>} /></Routes></MemoryRouter></QueryClientProvider>;
  return { ...render(strict ? <StrictMode>{view()}</StrictMode> : view()), view, client };
}
beforeEach(() => {
  vi.resetAllMocks();
  session = { status: "signed-in", user: { id: "a", email: "a@example.test", name: "A", avatarUrl: null }, google: true };
  vi.mocked(cloud.sharedDiagram).mockResolvedValue(info);
  vi.mocked(cloud.copyShared).mockResolvedValue({ name: "one-copy.dg" });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("shared diagrams", () => {
  it("tracks diagram created with the kind bound when the copy started, not the later cache state", async () => {
    let reply: (value: { name: string }) => void = () => undefined;
    vi.mocked(cloud.copyShared).mockReturnValue(new Promise((resolve) => { reply = resolve; }));
    const page = mount("/s/first");
    fireEvent.click(await screen.findByRole("button", { name: "Make a copy" }));
    await waitFor(() => expect(cloud.copyShared).toHaveBeenCalledWith("first"));
    // The shared cache refreshes to a different kind while the copy is in flight.
    await act(async () => { page.client.setQueryData(keys.shared("first", "a"), { ...info, kind: "sequence" }); });
    await act(async () => { reply({ name: "one-copy.dg" }); });
    await waitFor(() => expect(trackDiagramCreated).toHaveBeenCalledWith("flow"));
    expect(trackDiagramCreated).toHaveBeenCalledTimes(1);
  });
  it("lets a failed automatic copy retry from the button", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<svg viewBox='0 0 10 10'></svg>", { headers: { "content-type": "image/svg+xml" } })));
    vi.mocked(cloud.copyShared).mockRejectedValueOnce(new Error("Try again"));
    mount("/s/first?copy=1&keep=yes");
    const button = await screen.findByRole("button", { name: "Make a copy" });
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Try again", "error"));
    expect(button.hasAttribute("disabled")).toBe(false);
    await waitFor(() => expect(screen.getByLabelText("Route").textContent).toBe("/s/first?keep=yes"));
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByLabelText("Route").textContent).toBe("/editor?space=&file=one-copy.dg"));
  });
  it("refreshes allowance and personal storage after a copy even if the view was closed", async () => {
    let reply!: (value: { name: string }) => void;
    vi.mocked(cloud.copyShared).mockReturnValue(new Promise((resolve) => { reply = resolve; }));
    const { client } = mount(); client.setQueryData(keys.private.account("a"), { cached: true });
    fireEvent.click(await screen.findByRole("button", { name: "Make a copy" }));
    fireEvent.click(screen.getByRole("link", { name: "Docs" })); reply({ name: "copy.dg" });
    await waitFor(() => expect(client.getQueryState(keys.private.account("a"))?.isInvalidated).toBe(true));
    expect(screen.getByLabelText("Route").textContent).toBe("/docs");
  });
  it("does not replay automatic copy under StrictMode", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    client.setQueryData(keys.shared("first", "a"), info);
    mount("/s/first?copy=1", true, client);
    await waitFor(() => expect(cloud.copyShared).toHaveBeenCalled());
    expect(cloud.copyShared).toHaveBeenCalledTimes(1);
  });
  it("ignores copy completion after navigating away", async () => {
    let reply!: (value: { name: string }) => void;
    vi.mocked(cloud.copyShared).mockReturnValue(new Promise((resolve) => { reply = resolve; }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Make a copy" }));
    fireEvent.click(screen.getByRole("link", { name: "Docs" }));
    reply({ name: "old-copy.dg" });
    await waitFor(() => expect(screen.getByLabelText("Route").textContent).toBe("/docs"));
    // Flush the mutation's queued callbacks before asserting the route remains.
    await waitFor(() => expect(cloud.copyShared).toHaveResolved());
    expect(screen.getByLabelText("Route").textContent).toBe("/docs");
  });
  it("ignores copy completion from a previous account", async () => {
    let reply!: (value: { name: string }) => void;
    vi.mocked(cloud.copyShared).mockReturnValue(new Promise((resolve) => { reply = resolve; }));
    const { view, rerender } = mount();
    fireEvent.click(await screen.findByRole("button", { name: "Make a copy" }));
    session = { status: "signed-in", user: { id: "b", email: "b@example.test", name: "B", avatarUrl: null }, google: true };
    rerender(view());
    await screen.findByRole("button", { name: "Make a copy" });
    reply({ name: "old-account-copy.dg" });
    await waitFor(() => expect(cloud.copyShared).toHaveResolved());
    expect(screen.getByLabelText("Route").textContent).toBe("/s/first");
  });
  it("ignores late errors after leaving the share", async () => {
    let reject!: (error: Error) => void;
    vi.mocked(cloud.copyShared).mockReturnValue(new Promise((_, fail) => { reject = fail; }));
    const { client } = mount();
    fireEvent.click(await screen.findByRole("button", { name: "Make a copy" }));
    fireEvent.click(screen.getByRole("link", { name: "Docs" }));
    reject(new Error("Old copy failed"));
    await waitFor(() => expect(client.getMutationCache().getAll()[0]?.state.status).toBe("error"));
    expect(toast).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Route").textContent).toBe("/docs");
  });
  it("only navigates for the current token when an older copy finishes later", async () => {
    let first!: (value: { name: string }) => void;
    let second!: (value: { name: string }) => void;
    vi.mocked(cloud.copyShared).mockImplementation((token) => new Promise((resolve) => {
      if (token === "first") first = resolve; else second = resolve;
    }));
    const { client } = mount();
    fireEvent.click(await screen.findByRole("button", { name: "Make a copy" }));
    fireEvent.click(screen.getByRole("link", { name: "Second share" }));
    await waitFor(() => expect(cloud.copyShared).toHaveBeenCalledWith("second"));
    second({ name: "second-copy.dg" });
    await waitFor(() => expect(screen.getByLabelText("Route").textContent).toBe("/editor?space=&file=second-copy.dg"));
    first({ name: "first-copy.dg" });
    await waitFor(() => expect(client.getMutationCache().getAll().every((mutation) => mutation.state.status === "success")).toBe(true));
    expect(screen.getByLabelText("Route").textContent).toBe("/editor?space=&file=second-copy.dg");
  });
  it("keeps a public diagram readable when the session check fails", async () => {
    session = { status: "error", message: "Sign-in unavailable" };
    vi.mocked(cloud.sharedDiagram).mockResolvedValue({ ...info, owned: true, space: "t:team" });
    mount();
    await screen.findByRole("heading", { name: "One" });
    expect(screen.queryByRole("link", { name: "Open in editor" })).toBeNull();
    expect(screen.getByRole("button", { name: "Make a copy" }).hasAttribute("disabled")).toBe(true);
  });
  it("uses a fresh automatic copy attempt for a different share token", async () => {
    vi.mocked(cloud.copyShared).mockRejectedValueOnce(new Error("First failed"));
    mount("/s/first?copy=1");
    await waitFor(() => expect(toast).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("link", { name: "Second share" }));
    await waitFor(() => expect(cloud.copyShared).toHaveBeenCalledWith("second"));
    expect(cloud.copyShared).toHaveBeenCalledTimes(2);
  });
  it("opens owned diagrams in the supplied workspace", async () => {
    vi.mocked(cloud.sharedDiagram).mockResolvedValue({ ...info, owned: true, space: "t:team" });
    mount();
    expect((await screen.findByRole("link", { name: "Open in editor" })).getAttribute("href")).toBe("/editor?space=t%3Ateam&file=one.dg");
  });
  it("keeps unresolved ownership out of the anonymous cache", async () => {
    session = { status: "pending" };
    vi.mocked(cloud.sharedDiagram).mockResolvedValue({ ...info, owned: true, space: "t:team" });
    const { view, rerender, client } = mount();
    await screen.findByRole("heading", { name: "One" });
    expect(screen.queryByRole("link", { name: "Open in editor" })).toBeNull();
    expect(client.getQueryData(keys.shared("first", "anonymous"))).toBeUndefined();
    session = { status: "signed-out", google: true };
    vi.mocked(cloud.sharedDiagram).mockResolvedValue(info);
    rerender(view());
    await screen.findByRole("button", { name: "Make a copy" });
    expect(screen.queryByRole("link", { name: "Open in editor" })).toBeNull();
  });
});
