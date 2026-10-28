// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

/** The analytics core is owned by another workstream; these tests stand in for
 * it so the journey layer stays contract-verifiable on its own. */
const analytics = vi.hoisted(() => ({
  captured: [] as Array<{ event: string; props?: Record<string, string | number | boolean> }>,
  consent: null as boolean | null,
  synced: [] as Array<string | null>,
}));

vi.mock("../src/shared/analytics.ts", () => ({
  getAnalyticsConsent: () => analytics.consent,
  setAnalyticsConsent: (value: boolean) => {
    analytics.consent = value;
  },
  captureAnalytics: (event: string, props?: Record<string, string | number | boolean>) => {
    analytics.captured.push(props === undefined ? { event } : { event, props });
  },
  syncAnalyticsUser: (id: string | null) => {
    analytics.synced.push(id);
  },
}));

import { CloudError } from "../src/shared/cloud.ts";
import { paths } from "../src/app/paths.ts";
import {
  clearSignInFlag,
  diagramKind,
  exportFormat,
  journeyRoute,
  kindValue,
  markSignInStarted,
  saveFailureReason,
  takeSignInFlag,
  trackDiagramSaved,
  trackEditorOpened,
  trackExportStarted,
  trackSaveFailure,
  trackPageView,
} from "../src/shared/journey.ts";

const TOKEN_43 = "a".repeat(43);
const TOKEN_UUID = "00000000-0000-4000-8000-000000000000";

/** The session hook is owned elsewhere; the identity-sync regressions below
 * drive it through a mutable stand-in. */
const session = vi.hoisted(() => ({
  state: { status: "pending" } as import("../src/app/session.ts").SessionState,
}));
vi.mock("../src/app/session.ts", () => ({ useSessionState: () => session.state }));

/** The identity test renders real React, so every test must start from a clean
 * slate: unmount anything a mid-test failure left behind and empty the stand-in
 * state, or earlier captures and identity syncs leak into later assertions. */
afterEach(async () => {
  const reactTesting = await import("@testing-library/react");
  reactTesting.cleanup();
  analytics.captured.length = 0;
  analytics.synced.length = 0;
});

describe("the journey identity sync", () => {
  it("retains the account through a session error and resets only on a resolved sign-out", async () => {
    const [{ MemoryRouter }, { createElement }, reactTesting, journeyModule] = await Promise.all([
      import("react-router-dom"),
      import("react"),
      import("@testing-library/react"),
      import("../src/app/journey.ts"),
    ]);
    analytics.captured.length = 0;
    analytics.synced.length = 0;
    function Harness(): null {
      journeyModule.useJourney();
      return null;
    }
    const element = () => createElement(MemoryRouter, null, createElement(Harness));
    const view = reactTesting.render(element());
    // Identity is learned once the session query lands.
    session.state = { status: "signed-in", user: { id: "u1", email: "u1@example.test", name: null, avatarUrl: null }, google: true };
    await reactTesting.act(async () => { view.rerender(element()); });
    expect(analytics.synced).toEqual(["u1"]);
    // A transient failure must not be mistaken for a sign-out.
    session.state = { status: "error", message: "offline" };
    await reactTesting.act(async () => { view.rerender(element()); });
    expect(analytics.synced).toEqual(["u1"]);
    reactTesting.cleanup();
    // Only an explicit signed-out resolution clears the identity: the fresh
    // harness starts with the session not yet resolved, so the reset comes
    // solely from the resolved signed-out status.
    session.state = { status: "pending" };
    const again = reactTesting.render(element());
    session.state = { status: "signed-out", google: true };
    await reactTesting.act(async () => { again.rerender(element()); });
    expect(analytics.synced).toEqual(["u1", null]);
    reactTesting.cleanup();
  });
});


describe("route sanitization", () => {
  it("resolves every static page of app/paths.ts to its own bounded name", () => {
    for (const [key, value] of Object.entries(paths)) {
      expect(journeyRoute(value), `${key} (${String(value)})`).toBe(key);
    }
  });

  it("never names a page for anything else", () => {
    expect(journeyRoute("/index.html")).toBeNull();
    expect(journeyRoute("/docs.html?from=mail#export")).toBeNull();
    expect(journeyRoute("/editor?file=some-file.dg")).not.toBe("editor");
    expect(journeyRoute("/s/9a3gT7sharedtoken")).toBeNull();
    expect(journeyRoute("/embed/abc-123")).toBeNull();
    expect(journeyRoute(`/p/${TOKEN_43}`), "deliveries viewer token").toBeNull();
    expect(journeyRoute(`/deliveries/${TOKEN_UUID}/view`)).toBeNull();
    expect(journeyRoute("/view/private-diagram-id")).toBeNull();
    expect(journeyRoute(`/diagrams/${TOKEN_UUID}/publishing`)).toBeNull();
    expect(journeyRoute("/totally-unknown")).toBeNull();
    expect(journeyRoute("/")).toBe("home");
    expect(journeyRoute("/editor")).toBe("editor");
  });
});

describe("event shaping", () => {
  afterEach(() => {
    analytics.captured.length = 0;
  });

  it("sends page views with the generic route name", () => {
    trackPageView("docs");
    expect(analytics.captured).toEqual([{ event: "dg_page_view", props: { route: "docs" } }]);
  });

  it("sends propless events well-formed", () => {
    trackEditorOpened();
    expect(analytics.captured).toEqual([{ event: "dg_editor_opened" }]);
  });

  it("derives the diagram kind from a source header, or nothing", () => {
    expect(diagramKind('sequence "Login"\nuser -> api: POST /login\n')).toBe("sequence");
    expect(diagramKind("# not imported, drawnio note\n\narchitecture \"Shop\"\nperson buyer\n")).toBe("architecture");
    expect(diagramKind("use ./system.dg\nshow buyer\n")).toBeNull();
    expect(diagramKind("")).toBeNull();
    expect(kindValue("gantt")).toBe("gantt");
    expect(kindValue("mermaid")).toBeNull();
    expect(diagramKind("mermaid")).toBeNull();
  });

  it("saves a saved-diagram event per bounded kind and skips nameless files", () => {
    trackDiagramSaved("flow");
    expect(analytics.captured).toEqual([{ event: "dg_diagram_saved", props: { kind: "flow" } }]);
    analytics.captured.length = 0;
    trackDiagramSaved("not-a-kind");
    expect(analytics.captured).toEqual([]);
  });

  it("maps an export kind to a bounded format and tracks the start", () => {
    trackExportStarted("png-dark");
    expect(analytics.captured).toEqual([{ event: "dg_export_started", props: { format: "png-dark" } }]);
    expect(exportFormat("docs")).toBe("docs");
    expect(exportFormat("share")).toBeNull();
  });

  it("maps a failed save to a reason enum, never a message", () => {
    const reason = saveFailureReason(new CloudError(401, "wrap up"));
    expect(["auth", "allowance", "conflict", "rate_limited", "server", "rejected", "network"]).toContain(reason);
    trackSaveFailure(reason);
    expect(analytics.captured).toEqual([{ event: "dg_diagram_save_failed", props: { reason } }]);
  });
});

describe("save failure reasons", () => {
  it("classifies statuses into the documented enum", () => {
    expect(saveFailureReason(new CloudError(401, "nope"))).toBe("auth");
    expect(saveFailureReason(new CloudError(403, "nope"))).toBe("auth");
    expect(saveFailureReason(new CloudError(402, "used up"))).toBe("allowance");
    expect(saveFailureReason(new CloudError(409, "changed somewhere else"))).toBe("conflict");
    expect(saveFailureReason(new CloudError(429, "pace"))).toBe("rate_limited");
    expect(saveFailureReason(new CloudError(404, "missing"))).toBe("rejected");
    expect(saveFailureReason(new CloudError(400, "bad"))).toBe("rejected");
    expect(saveFailureReason(new CloudError(500, "boom"))).toBe("server");
    expect(saveFailureReason(new CloudError(503, "boom"))).toBe("server");
    expect(saveFailureReason(new TypeError("fetch failed"))).toBe("network");
    expect(saveFailureReason(undefined)).toBe("network");
  });
});

describe("the sign-in marker", () => {
  it("survives until consumed once", () => {
    clearSignInFlag();
    markSignInStarted();
    expect(takeSignInFlag()).toBe(true);
    expect(takeSignInFlag()).toBe(false);
    markSignInStarted();
    clearSignInFlag();
    expect(takeSignInFlag()).toBe(false);
  });
});

describe("page views after opt-in", () => {
  it("sends the landing page's view once Allow is stored after seeing it undecided", async () => {
    const [{ MemoryRouter }, { createElement }, reactTesting, journeyModule] = await Promise.all([
      import("react-router-dom"),
      import("react"),
      import("@testing-library/react"),
      import("../src/app/journey.ts"),
    ]);
    analytics.consent = null;
    function Harness(): null {
      journeyModule.useJourney();
      return null;
    }
    const element = () => createElement(MemoryRouter, null, createElement(Harness));
    const view = reactTesting.render(element());
    // Undecided at entry time: the landing page is seen but not yet captured.
    expect(analytics.captured).toEqual([]);
    // The banner's Allow lands through the shared consent store.
    await reactTesting.act(() => { journeyModule.saveAnalyticsConsent(true); });
    expect(analytics.captured).toEqual([{ event: "dg_page_view", props: { route: "home" } }]);
    // And never twice: unrelated rerenders while consent stays on are silent.
    await reactTesting.act(async () => { view.rerender(element()); });
    expect(analytics.captured).toEqual([{ event: "dg_page_view", props: { route: "home" } }]);
  });
});
