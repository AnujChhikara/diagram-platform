// @vitest-environment jsdom
// Real-SDK integration test: the actual posthog-js is used, with only the
// network transports stubbed. `posthog.capture` is spied on but still executes,
// so `before_send` in `shared/analytics.ts` must survive live SDK behaviour.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

const TOKEN = "phc_test";
const HOST = "https://us.i.posthog.com";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Minimal shape of a posthog-js `CaptureResult` (guessed at runtime, not via
 * a mock — the real SDK runs underneath and produces this object). */
type CaptureResult = {
  event: string;
  uuid: string;
  timestamp?: unknown;
  properties: Record<string, unknown>;
};

function readCaptureResult(value: unknown): CaptureResult {
  if (!value || typeof value !== "object") {
    throw new Error(`capture returned ${String(value)}, expected an event object`);
  }
  const source = value as { properties?: unknown };
  if (!source.properties || typeof source.properties !== "object") {
    throw new Error("capture result has no properties object");
  }
  const result = value as CaptureResult & { properties: Record<string, unknown> };
  if (typeof result.event !== "string" || typeof result.uuid !== "string") {
    throw new Error("capture result is missing event/uuid transport fields");
  }
  return result;
}

let posthogJs: typeof import("posthog-js")["default"];
let analytics: typeof import("../src/shared/analytics.ts");
let captureSpy: MockInstance | undefined;
const transport = vi.fn(async (): Promise<Response> =>
  new Response(JSON.stringify({ status: 1 }), {
    status: 200,
    headers: { "content-type": "application/json" },
  }),
);

beforeAll(async () => {
  // Env is stubbed before either module is imported; the analytics module
  // reads `import.meta.env` statically so `vi.stubEnv` reaches it.
  vi.stubEnv("VITE_POSTHOG_PROJECT_TOKEN", TOKEN);
  vi.stubEnv("VITE_POSTHOG_HOST", HOST);

  // The only stubbed layer: the network. posthog-js reads `globalThis.fetch`
  // at import time, so the stub must be installed before the SDK loads.
  vi.stubGlobal("fetch", transport);

  // Real SDK — no vi.mock.
  posthogJs = (await import("posthog-js")).default;
  analytics = await import("../src/shared/analytics.ts");

  // Spy on real capture and let it execute (no call-through suppression).
  captureSpy = vi.spyOn(posthogJs, "capture") as MockInstance;
});

afterAll(() => {
  try {
    posthogJs.reset();
  } catch {
    // teardown is best-effort
  }
  try {
    posthogJs.opt_out_capturing();
  } catch {
    // teardown is best-effort
  }
  captureSpy?.mockRestore();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  window.localStorage.clear();
});

describe("analytics -> real posthog-js integration", () => {
  it("does not capture or send any network request before consent", () => {
    expect(analytics.getAnalyticsConsent()).toBeNull();

    expect(analytics.captureAnalytics("dg_page_view", { route: "agents" })).toBeUndefined();

    expect(captureSpy).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it("captures with consent and rebuilds the live SDK event", () => {
    analytics.setAnalyticsConsent(true);
    expect(analytics.getAnalyticsConsent()).toBe(true);

    // The SDK must really have been initialised with the stubbed env values.
    expect(captureSpy).toBeDefined();

    const returned: unknown = analytics.captureAnalytics("dg_page_view", {
      route: "agents",
    });

    // capture() really ran, via the spy.
    const lastCall = captureSpy?.mock.calls.at(-1);
    expect(lastCall).toBeDefined();
    expect(lastCall?.[0]).toBe("dg_page_view");
    expect(lastCall?.[1]).toMatchObject({ app: "dg", route: "agents" });

    // The returned capture result must be the rebuilt event, not undefined.
    const result = readCaptureResult(returned);
    expect(result.event).toBe("dg_page_view");

    const uuid = result.uuid;
    expect(uuid).toMatch(UUID_PATTERN);

    const distinctId = result.properties["distinct_id"];
    expect(typeof distinctId).toBe("string");
    expect(distinctId as string).toMatch(UUID_PATTERN);

    expect(result.properties["token"]).toBe(TOKEN);
    expect(result.properties["app"]).toBe("dg");
    expect(result.properties["route"]).toBe("agents");

    // URL/referrer noise must be stripped from the outgoing event.
    for (const forbidden of ["$current_url", "referrer", "$referrer", "$pathname", "url"]) {
      expect(result.properties[forbidden], forbidden).toBeUndefined();
    }

    // timestamp is optional transport; if present it must be well formed.
    if (result.timestamp !== undefined) {
      const parsed =
        result.timestamp instanceof Date
          ? result.timestamp
          : new Date(result.timestamp as string | number);
      expect(parsed.getTime()).not.toBeNaN();
    }
  });

  it("captures nothing again after consent is revoked", () => {
    const callsBefore = captureSpy?.mock.calls.length ?? 0;
    const transportsBefore = transport.mock.calls.length;

    analytics.setAnalyticsConsent(false);
    expect(analytics.getAnalyticsConsent()).toBe(false);

    expect(analytics.captureAnalytics("dg_page_view", { route: "agents" })).toBeUndefined();

    expect(captureSpy?.mock.calls.length).toBe(callsBefore);
    // Even a queued event must not leave through the transport.
    expect(transport.mock.calls.length).toBe(transportsBefore);
  });
});
