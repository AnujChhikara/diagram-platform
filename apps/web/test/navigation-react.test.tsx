// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClient } from "../src/app/query-client.ts";
import { App } from "../src/app/App.tsx";
import { canonicalPath } from "../src/app/paths.ts";
import { AppLink } from "../src/components/AppLink.tsx";

vi.mock("../src/features/home/HomePage.tsx", () => ({ HomePage: () => <main>Homepage</main> }));
vi.mock("../src/features/docs/DocsPage.tsx", () => ({ DocsPage: () => <main id="export">Documentation</main> }));
vi.mock("../src/features/editor/EditorPage.tsx", () => ({ EditorPage: () => <main>Workbench</main> }));
vi.mock("../src/features/templates/TemplatesPage.tsx", () => ({ TemplatesPage: () => <main>Templates view</main> }));
vi.mock("../src/features/agents/AgentsPage.tsx", () => ({ AgentsPage: () => <main>Agents view</main> }));
vi.mock("../src/features/help/HelpPages.tsx", () => ({ PrivacyPage: () => <main>Privacy view</main> }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("retains the same header across local routes, legacy redirects, back and forward without network calls", async () => {
  const client = createQueryClient();
  const fetcher = vi.fn(async () => {
    throw new Error("unexpected network call");
  });
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("scrollTo", vi.fn());
  HTMLElement.prototype.scrollIntoView = vi.fn();

  let navigate!: ReturnType<typeof useNavigate>;
  let currentLocation!: ReturnType<typeof useLocation>;
  function RouterProbe() {
    navigate = useNavigate();
    currentLocation = useLocation();
    return null;
  }

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <App />
        <RouterProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await screen.findByText("Homepage");
  const header = document.querySelector(".site-header");
  expect(header).toBeTruthy();

  const nav = screen.getByRole("navigation", { name: "Main" });
  fireEvent.click(within(nav).getByRole("link", { name: "Docs" }));
  await screen.findByText("Documentation");
  expect(currentLocation.pathname).toBe("/docs");
  expect(document.querySelector(".site-header")).toBe(header);

  fireEvent.click(within(nav).getByRole("link", { name: "Templates" }));
  await screen.findByText("Templates view");
  expect(currentLocation.pathname).toBe("/templates");

  fireEvent.click(within(nav).getByRole("link", { name: "MCP" }));
  await screen.findByText("Agents view");
  expect(currentLocation.pathname).toBe("/agents");

  fireEvent.click(within(nav).getByRole("link", { name: "Editor" }));
  await screen.findByText("Workbench");
  expect(currentLocation.pathname).toBe("/editor");

  await act(async () => {
    await navigate(-1);
  });
  await screen.findByText("Agents view");

  await act(async () => {
    await navigate(1);
  });
  await screen.findByText("Workbench");

  await act(async () => {
    await navigate("/docs.html?from=test#export");
  });
  await screen.findByText("Documentation");
  expect(currentLocation.pathname).toBe("/docs");
  expect(currentLocation.search).toBe("?from=test");
  expect(currentLocation.hash).toBe("#export");

  await act(async () => {
    await navigate("/diagrams");
  });
  await screen.findByText("Workbench");
  expect(currentLocation.pathname).toBe("/editor");

  await act(async () => {
    await navigate("/diagrams.html");
  });
  await screen.findByText("Workbench");
  expect(currentLocation.pathname).toBe("/editor");

  await act(async () => {
    await navigate("/privacy.html");
  });
  await screen.findByText("Privacy view");
  expect(currentLocation.pathname).toBe("/privacy");

  expect(document.querySelector(".site-header")).toBe(header);
  expect(fetcher).not.toHaveBeenCalled();
  client.clear();
});

it("canonicalizes legacy local links and keeps download and external links as native anchors", () => {
  expect(canonicalPath("/docs.html#export")).toBe("/docs#export");
  expect(canonicalPath("/diagrams?view=list")).toBe("/editor?view=list");
  expect(canonicalPath("/editor.html?from=docs#top")).toBe("/editor?from=docs#top");
  expect(canonicalPath("/templates.html")).toBe("/templates");
  expect(canonicalPath("/agents.html")).toBe("/agents");
  expect(canonicalPath("/privacy.html")).toBe("/privacy");

  render(
    <MemoryRouter>
      <AppLink href="https://example.com/guide">External</AppLink>
      <AppLink href="/s/a.svg" download="a.svg">Download</AppLink>
      <AppLink href="/docs.html#export">Docs</AppLink>
      <AppLink href="/diagrams.html">Legacy Editor</AppLink>
    </MemoryRouter>,
  );

  expect(screen.getByText("External").getAttribute("href")).toBe("https://example.com/guide");
  expect(screen.getByText("Download").hasAttribute("download")).toBe(true);
  expect(screen.getByText("Docs").getAttribute("href")).toBe("/docs#export");
  expect(screen.getByText("Legacy Editor").getAttribute("href")).toBe("/editor");
});
