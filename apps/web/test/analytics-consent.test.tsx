// @vitest-environment jsdom
/** Tests for the consent surfaces (`ConsentBanner` and `AnalyticsChoice`) and the
 * React consent store they share. The analytics core is the contract boundary:
 * it is stubbed here so these tests only assert what the UI itself does — and in
 * particular that a consent change never captures an analytics event by itself.
 * The core's own behaviour is covered by `analytics.test.ts`. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  consent: null as boolean | null,
  captured: [] as Array<{ event: string; props?: Record<string, string | number | boolean> }>,
}));

vi.mock("../src/shared/analytics.ts", () => ({
  getAnalyticsConsent: () => state.consent,
  setAnalyticsConsent: (value: boolean) => {
    state.consent = value;
  },
  captureAnalytics: (event: string, props?: Record<string, string | number | boolean>) => {
    state.captured.push(props === undefined ? { event } : { event, props });
  },
  syncAnalyticsUser: (_id: string | null) => {},
}));

vi.mock("../src/shared/ui.ts", () => ({
  toast: vi.fn(),
}));

import { AnalyticsChoice } from "../src/components/AnalyticsChoice.tsx";
import { ConsentBanner } from "../src/components/ConsentBanner.tsx";

function Harness({ at = "/" }: { at?: string }) {
  return (
    <MemoryRouter initialEntries={[at]}>
      <ConsentBanner />
      <AnalyticsChoice />
    </MemoryRouter>
  );
}

afterEach(cleanup);

beforeEach(() => {
  state.consent = null;
  state.captured.length = 0;
});

it("asks once, non-modally, while the choice is undecided", () => {
  render(<Harness />);
  const prompt = screen.getByRole("region", { name: "Product analytics consent" });
  expect(prompt.querySelector("h2")?.textContent).toContain("Help improve dg");
  expect(screen.getByRole("button", { name: "Allow analytics" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Decline" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Privacy notice" })).toBeTruthy();
  expect(state.captured).toEqual([]);
});

it("allows, then never asks again and captures nothing by the choice itself", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Allow analytics" }));
  expect(state.consent).toBe(true);
  expect(screen.queryByRole("region", { name: "Product analytics consent" })).toBeNull();
  expect(state.captured).toEqual([]);
});

it("declines, then never asks again and captures nothing by the choice itself", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Decline" }));
  expect(state.consent).toBe(false);
  expect(screen.queryByRole("region", { name: "Product analytics consent" })).toBeNull();
  expect(state.captured).toEqual([]);
});

it("stays away when the choice was already stored", () => {
  state.consent = true;
  render(<Harness />);
  expect(screen.queryByRole("region", { name: "Product analytics consent" })).toBeNull();
  state.consent = false;
  render(<Harness />);
  expect(screen.queryByRole("region", { name: "Product analytics consent" })).toBeNull();
});

it("steps aside where the same choice lives permanently, on the privacy page", () => {
  render(<Harness at="/privacy" />);
  expect(screen.queryByRole("region", { name: "Product analytics consent" })).toBeNull();
  expect(screen.getByRole("radiogroup", { name: "Product analytics preference" })).toBeTruthy();
});

it("the privacy-page radios reflect the saved choice and can change it", () => {
  state.consent = false;
  render(<Harness at="/privacy" />);
  const allow = screen.getByRole("radio", { name: "Allow analytics" });
  const decline = screen.getByRole("radio", { name: "Decline" });
  expect((decline as HTMLInputElement).checked).toBe(true);
  expect((allow as HTMLInputElement).checked).toBe(false);
  expect(screen.getByText("Analytics is off. Change it here whenever you like.")).toBeTruthy();

  fireEvent.click(allow);
  expect(state.consent).toBe(true);
  expect((allow as HTMLInputElement).checked).toBe(true);
  expect((decline as HTMLInputElement).checked).toBe(false);
  expect(screen.getByText("Analytics is on. Change it here whenever you like.")).toBeTruthy();
  expect(state.captured).toEqual([]);
});

it("announces the undecided state honestly before a choice exists", () => {
  render(<Harness />);
  expect(screen.getByText("No choice saved yet. Nothing is tracked until you choose Allow or Decline.")).toBeTruthy();
  expect((screen.getByRole("radio", { name: "Allow analytics" }) as HTMLInputElement).checked).toBe(false);
  expect((screen.getByRole("radio", { name: "Decline" }) as HTMLInputElement).checked).toBe(false);
});

it("banner and privacy controls share one store: a choice from either dismisses the prompt", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("radio", { name: "Allow analytics" }));
  expect(state.consent).toBe(true);
  expect(screen.queryByRole("region", { name: "Product analytics consent" })).toBeNull();
});
