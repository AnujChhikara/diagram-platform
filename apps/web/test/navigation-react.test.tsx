// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClient } from "../src/app/query-client.ts";
import { App } from "../src/app/App.tsx";
import { signInUrl } from "../src/shared/session.ts";
import { AppLink } from "../src/components/AppLink.tsx";
vi.mock("../src/features/home/HomePage.tsx", () => ({HomePage:()=> <main>Homepage</main>}));
vi.mock("../src/features/docs/DocsPage.tsx", () => ({DocsPage:()=> <main id="export">Documentation</main>}));
vi.mock("../src/features/editor/EditorPage.tsx", () => ({EditorPage:()=> <main>Workbench</main>}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("retains the same header and cached session across navigation, legacy links, back and forward", async () => {
  const client = createQueryClient();
  const user = { id: "nav-user", email: "nav@example.test", name: "Nav", avatarUrl: null };
  const fetcher = vi.fn(async () => Response.json({cloud:true,user,google:true}));
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("scrollTo", vi.fn());
  HTMLElement.prototype.scrollIntoView = vi.fn();
  let navigate!: ReturnType<typeof useNavigate>;
  function History() { navigate = useNavigate(); return null; }
  render(<QueryClientProvider client={client}><MemoryRouter><App /><History /></MemoryRouter></QueryClientProvider>);
  await screen.findByText("Homepage");
  await screen.findByRole("button", { name: "Account: nav@example.test" });
  const header = document.querySelector(".site-header");
  fireEvent.click(within(document.getElementById("account-menu")!).getByRole("link", { name: "Docs", hidden: true }));
  await screen.findByText("Documentation");
  expect(document.querySelector(".site-header")).toBe(header);
  fireEvent.click(within(screen.getByRole("navigation", {name:"Main"})).getByRole("link",{name:"Editor"}));
  await screen.findByText("Workbench");
  await act(async()=> { await navigate(-1); });
  await screen.findByText("Documentation");
  await act(async()=> { await navigate(1); });
  await screen.findByText("Workbench");
  await act(async()=> { await navigate("/docs.html?from=test#export"); });
  await screen.findByText("Documentation");
  expect(document.querySelector(".site-header")).toBe(header);
  expect(fetcher).toHaveBeenCalledTimes(1);
  client.clear();
});
it("keeps OAuth returns complete and download/auth links as native anchors", () => {
  expect(signInUrl("/editor?space=t%3Ateam#file")).toBe("/auth/google?return=%2Feditor%3Fspace%3Dt%253Ateam%23file");
  render(<MemoryRouter><AppLink href="/auth/google?return=%2Feditor">Google</AppLink><AppLink href="/s/a.svg" download="a.svg">Download</AppLink><AppLink href="/docs.html#export">Docs</AppLink></MemoryRouter>);
  expect(screen.getByText("Google").getAttribute("href")).toContain("/auth/google");
  expect(screen.getByText("Download").hasAttribute("download")).toBe(true);
  expect(screen.getByText("Docs").getAttribute("href")).toBe("/docs#export");
});
