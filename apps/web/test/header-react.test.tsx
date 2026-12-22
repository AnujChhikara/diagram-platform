// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Header } from "../src/components/Header.tsx";

let colorSchemeMeta: HTMLMetaElement | null = null;

beforeEach(() => {
  localStorage.clear();
  colorSchemeMeta = document.createElement("meta");
  colorSchemeMeta.name = "color-scheme";
  colorSchemeMeta.content = "light dark";
  document.head.append(colorSchemeMeta);
});

afterEach(() => {
  cleanup();
  colorSchemeMeta?.remove();
  colorSchemeMeta = null;
});

function renderHeader(initialEntries = ["/"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <Header />
    </MemoryRouter>,
  );
}

it("exposes a navigation disclosure, closes on Escape, and returns focus to its trigger", () => {
  renderHeader();
  const toggle = screen.getByRole("button", { name: "Open navigation" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(toggle.getAttribute("aria-controls")).toBe(screen.getByRole("navigation", { name: "Main" }).id);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(toggle);
});

it("places navigation after its trigger in keyboard order and dismisses it on selection or outside interaction", () => {
  renderHeader();
  const toggle = screen.getByRole("button", { name: "Open navigation" });
  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(toggle.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  fireEvent.click(toggle);
  fireEvent.click(within(nav).getByRole("link", { name: "MCP" }));
  expect(toggle.getAttribute("aria-expanded")).toBe("false");

  fireEvent.click(toggle);
  fireEvent.pointerDown(screen.getByRole("button", { name: /Switch to (dark|light) theme/ }));
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
});

it("shows local navigation links without account, pricing, or cloud entries", () => {
  const home = renderHeader(["/"]);
  expect(screen.getByRole("link", { name: "dg" }).getAttribute("href")).toBe("/");
  expect(screen.getByRole("link", { name: "Open editor" }).getAttribute("href")).toBe("/editor");

  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(within(nav).getByRole("link", { name: "Editor" }).getAttribute("href")).toBe("/editor");
  expect(within(nav).getByRole("link", { name: "Templates" }).getAttribute("href")).toBe("/templates");
  expect(within(nav).getByRole("link", { name: "Docs" }).getAttribute("href")).toBe("/docs");
  expect(within(nav).getByRole("link", { name: "MCP" }).getAttribute("href")).toBe("/agents");
  expect(within(nav).getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");

  expect(screen.queryByRole("link", { name: "Pricing" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Integrations" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Workspace" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Teams" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Account/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /Sign in/i })).toBeNull();
  expect(screen.queryByRole("button", { name: "Product" })).toBeNull();
  home.unmount();

  renderHeader(["/editor"]);
  expect(screen.queryByRole("link", { name: "Open editor" })).toBeNull();
  const editorNav = screen.getByRole("navigation", { name: "Main" });
  expect(within(editorNav).getByRole("link", { name: "Editor" }).getAttribute("aria-current")).toBe("page");
});

it("toggles the color scheme from the header theme button", () => {
  renderHeader(["/"]);
  const button = screen.getByRole("button", { name: /Switch to (dark|light) theme/ });
  const initialLabel = button.getAttribute("aria-label");
  fireEvent.click(button);
  expect(button.getAttribute("aria-label")).not.toBe(initialLabel);
  fireEvent.click(button);
  expect(button.getAttribute("aria-label")).toBe(initialLabel);
});
