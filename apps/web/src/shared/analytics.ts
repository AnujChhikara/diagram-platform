import * as PostHogModule from "posthog-js";

type PostHogClient = {
  init?: (key: string, config?: Record<string, unknown>) => unknown;
  capture?: (event: string, properties?: Record<string, unknown>) => unknown;
  identify?: (id: string, properties?: Record<string, unknown>) => unknown;
  reset?: () => unknown;
  opt_out_capturing?: () => unknown;
  opt_in_capturing?: () => unknown;
};

const posthog = ((PostHogModule as { default?: unknown }).default ?? PostHogModule) as PostHogClient;

const APP_NAME = "dg";
/** The only consent record this app reads or writes. It is namespaced so it can
 * never be confused with another product sharing the origin. */
const CONSENT_KEY = "dg:analytics:consent";
const TOKEN_ENV = "VITE_POSTHOG_PROJECT_TOKEN";
const HOST_ENV = "VITE_POSTHOG_HOST";

/* ------------------------------------------------------------------------- *
 * Event catalogue
 *
 * Every property is a finite allowlist. Nothing free-form (paths, file names,
 * error text, emails, URLs) can become a property, even if a caller passes it.
 * Keep these lists in sync with `shared/journey.ts` and the language model.
 * ------------------------------------------------------------------------- */

const ROUTES = [
  "home",
  "editor",
  "docs",
  "agents",
  "diagrams",
  "teams",
  "account",
  "templates",
  "integrations",
  "pricing",
  "privacy",
  "support",
] as const;

/** Mirrors `DIAGRAM_KINDS` in `shared/dg-language.ts` / `@dg/model/kinds`
 * exactly, order included, so the mirror can be diffed by eye. */
const DIAGRAM_KINDS = [
  "model",
  "flow",
  "sequence",
  "architecture",
  "er",
  "class",
  "mindmap",
  "gantt",
  "state",
  "swimlane",
  "timeline",
  "orgchart",
  "c4",
  "quadrant",
  "sankey",
  "venn",
  "usecase",
  "deployment",
  "network",
  "dfd",
  "tree",
  "wbs",
  "git",
  "chart",
  "kanban",
  "journey",
] as const;

/** Mirrors `ExportFormat` in `shared/journey.ts`. */
const EXPORT_FORMATS = [
  "png",
  "png-dark",
  "jpeg",
  "pdf",
  "svg",
  "copy-svg",
  "mermaid",
  "mermaid-file",
  "source",
  "docs",
  "markdown",
] as const;

/** Mirrors `SaveFailureReason` in `shared/journey.ts`. */
const SAVE_REASONS = ["auth", "allowance", "conflict", "rate_limited", "server", "rejected", "network"] as const;

/** Mirrors `AgentSetupAction` in `shared/journey.ts`. */
const AGENT_ACTIONS = ["token_created", "instructions_copied", "server_url_copied"] as const;

const EVENT_PROPERTIES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  dg_page_view: { route: ROUTES },
  dg_editor_opened: {},
  dg_sign_in_started: {},
  dg_sign_in_succeeded: {},
  dg_diagram_created: { kind: DIAGRAM_KINDS },
  dg_diagram_saved: { kind: DIAGRAM_KINDS },
  dg_diagram_save_failed: { reason: SAVE_REASONS },
  dg_export_started: { format: EXPORT_FORMATS },
  dg_export_succeeded: { format: EXPORT_FORMATS },
  dg_export_failed: { format: EXPORT_FORMATS },
  dg_agent_setup: { action: AGENT_ACTIONS },
};

const ALLOWED_EVENTS = new Set(Object.keys(EVENT_PROPERTIES));

let memoryConsent: boolean | null = null;
let storageUnavailable = false;
let sdkInitialized = false;
let capturing = false;
let currentUserId: string | null = null;
/** The project token the SDK was initialised with. Outgoing events may only
 * carry this exact value in `properties.token`; anything else is dropped. */
let activeToken = "";

function readEnv(): { token: unknown; host: unknown } {
  try {
    // Vite only injects `import.meta.env` (and `vi.stubEnv` only updates it)
    // when it is accessed statically as `import.meta.env.<NAME>`. Reading the
    // whole object dynamically leaves the Vite-injected env unavailable.
    return {
      token: import.meta.env.VITE_POSTHOG_PROJECT_TOKEN,
      host: import.meta.env.VITE_POSTHOG_HOST,
    };
  } catch {
    return { token: undefined, host: undefined };
  }
}

function readToken(value: unknown): string {
  if (typeof value !== "string") return "";
  const token = value.trim();
  if (token.length === 0 || token.length > 256) return "";
  if (!/^[A-Za-z0-9._-]+$/.test(token)) return "";
  return token;
}

/** An ingestion host must be explicit and HTTPS. There is deliberately no
 * "undefined host" path, because that makes the SDK silently fall back to the
 * project's public default host. */
function readHost(value: unknown): string {
  if (typeof value !== "string") return "";
  const raw = value.trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return "";
    if (!url.hostname || url.username || url.password) return "";
    if (url.search || url.hash) return "";
    const path = url.pathname.replace(/\/+$/, "");
    return `${url.origin}${path}`;
  } catch {
    return "";
  }
}

function readConfig(): { token: string; host: string } {
  const env = readEnv();
  return { token: readToken(env.token), host: readHost(env.host) };
}

function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    // Storage can be blocked by policy or by a hostile embed.
    return null;
  }
}

export function getAnalyticsConsent(): boolean | null {
  const storage = getStorage();
  if (storage && !storageUnavailable) {
    try {
      const raw = storage.getItem(CONSENT_KEY);
      if (raw === "true") return true;
      if (raw === "false") return false;
      return null;
    } catch {
      storageUnavailable = true;
    }
  }
  return memoryConsent;
}

export function setAnalyticsConsent(value: boolean): void {
  memoryConsent = value;

  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(CONSENT_KEY, value ? "true" : "false");
      storageUnavailable = false;
    } catch {
      storageUnavailable = true;
    }
  }

  if (!value) {
    disableCapturing();
    return;
  }

  if (ensureCapturing() && currentUserId) {
    try {
      posthog.identify?.(currentUserId);
    } catch {
      // ignore SDK errors
    }
  }
}

/**
 * The distinct id is an opaque, server-issued account id. Reject anything that
 * could carry PII or raw application text (emails, file names, error messages).
 */
function sanitizeUserId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  if (id.length < 8 || id.length > 64) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) return null;
  return id;
}

function sanitizeProperties(
  event: string,
  properties?: Record<string, unknown>,
): Record<string, string> {
  const result: Record<string, string> = { app: APP_NAME };
  const fields = EVENT_PROPERTIES[event];
  if (!fields || !properties || typeof properties !== "object" || Array.isArray(properties)) {
    return result;
  }

  for (const [key, allowed] of Object.entries(fields)) {
    if (!Object.prototype.hasOwnProperty.call(properties, key)) continue;
    const value = properties[key];
    if (typeof value === "string" && allowed.includes(value)) result[key] = value;
  }
  return result;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

/** The SDK always stamps events with a generated UUID. Anything else (paths,
 * URLs, caller text) is malformed transport and the whole event is dropped. */
function readTransportUuid(value: unknown): string | null {
  return typeof value === "string" && UUID_PATTERN.test(value) ? value : null;
}

function readTransportTimestamp(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null;
  }
  if (typeof value === "string" && ISO_TIMESTAMP_PATTERN.test(value)) {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }
  return null;
}

/** A distinct id is either an SDK-generated anonymous UUID or the opaque,
 * server-issued account id accepted by {@link sanitizeUserId}. */
function readDistinctId(value: unknown): string | null {
  if (typeof value === "string" && UUID_PATTERN.test(value)) return value;
  return sanitizeUserId(value);
}

/**
 * Rebuild every outgoing event from scratch. The transport fields PostHog
 * ingestion requires are preserved:
 *
 * - `event` and `uuid`;
 * - `timestamp` when the SDK supplies one (an ISO timestamp string is
 *   normalised to a `Date` so the SDK can still serialise it). The SDK types
 *   declare `timestamp?: Date`, so an absent timestamp is valid and is simply
 *   omitted — the SDK stamps the event itself;
 * - `properties.token`, which must equal the configured project token. The
 *   official SDK issue (PostHog/posthog-js#3438) reports HTTP 401 when
 *   `properties.token` is stripped by `before_send`;
 * - `properties.distinct_id`, without which the event cannot be attributed.
 *
 * Everything else — `$current_url`, `$referrer`, `$pathname`, `$session_id`,
 * `$device_id`, `$set`, `$set_once`, `$lib`, caller-supplied extras — is
 * removed. The only surviving payload is `app: "dg"` plus values the catalogue
 * approves for that exact event.
 *
 * `$identify` is the single exception: it exists only to link the SDK's
 * anonymous id to the opaque account id. It keeps `distinct_id` and, when the
 * SDK supplies one, `$anon_distinct_id`; `$set`/`$set_once` are dropped so no
 * person properties (emails, names) can leave the app.
 */
function beforeSend(event: unknown): unknown {
  try {
    if (!event || typeof event !== "object") return null;
    const source = event as {
      event?: unknown;
      properties?: unknown;
      uuid?: unknown;
      timestamp?: unknown;
      distinct_id?: unknown;
    };
    if (typeof source.event !== "string") return null;
    if (source.event !== "$identify" && !ALLOWED_EVENTS.has(source.event)) return null;

    const properties =
      source.properties && typeof source.properties === "object" && !Array.isArray(source.properties)
        ? (source.properties as Record<string, unknown>)
        : {};

    const token = properties.token;
    if (typeof token !== "string" || !activeToken || token !== activeToken) return null;

    // `distinct_id` normally lives in properties; older SDK builds may only set
    // the top-level mirror. A malformed properties value fails closed.
    const distinctId = Object.prototype.hasOwnProperty.call(properties, "distinct_id")
      ? readDistinctId(properties.distinct_id)
      : readDistinctId(source.distinct_id);
    if (!distinctId) return null;

    const uuid = readTransportUuid(source.uuid);
    if (!uuid) return null;

    // `timestamp` is optional in the SDK's `CaptureResult` (`timestamp?: Date`).
    // An absent value is valid transport and is omitted from the rebuilt event;
    // a provided value must still be a well-formed timestamp.
    const providedTimestamp = source.timestamp;
    const timestamp =
      providedTimestamp === undefined ? undefined : readTransportTimestamp(providedTimestamp);
    if (providedTimestamp !== undefined && !timestamp) return null;

    if (source.event === "$identify") {
      const identifyProperties: Record<string, unknown> = {
        token,
        distinct_id: distinctId,
        app: APP_NAME,
      };
      if (Object.prototype.hasOwnProperty.call(properties, "$anon_distinct_id")) {
        const anonymousId = readDistinctId(properties.$anon_distinct_id);
        if (!anonymousId) return null;
        identifyProperties.$anon_distinct_id = anonymousId;
      }
      return {
        event: "$identify",
        uuid,
        ...(timestamp ? { timestamp } : {}),
        properties: identifyProperties,
      };
    }

    return {
      event: source.event,
      uuid,
      ...(timestamp ? { timestamp } : {}),
      properties: {
        token,
        distinct_id: distinctId,
        ...sanitizeProperties(source.event, properties),
      },
    };
  } catch {
    return null;
  }
}

function buildConfig(host: string): Record<string, unknown> {
  return {
    api_host: host,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_dead_clicks: false,
    capture_exceptions: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_surveys_automatic_display: true,
    enable_heatmaps: false,
    enable_recording_console_log: false,
    advanced_disable_flags: true,
    advanced_disable_decide: true,
    // Nothing may leave before the app explicitly calls `opt_in_capturing`.
    opt_out_capturing_by_default: true,
    before_send: beforeSend,
  };
}

function disableCapturing(): void {
  if (sdkInitialized) {
    try {
      posthog.reset?.();
    } catch {
      // ignore SDK errors
    }
    try {
      posthog.opt_out_capturing?.();
    } catch {
      // ignore SDK errors
    }
  }
  capturing = false;
}

/** Initialise once, then keep capture active. A withdrawn consent never
 * re-initialises the SDK: re-opt-in only flips the SDK back on. */
function ensureCapturing(): boolean {
  if (!getAnalyticsConsent()) return false;

  const { token, host } = readConfig();
  if (!token || !host) return false;

  if (!sdkInitialized) {
    const previousToken = activeToken;
    // Set before `init` so any event the SDK emits synchronously during boot
    // still carries a token `before_send` recognises.
    activeToken = token;
    try {
      posthog.init?.(token, buildConfig(host));
      sdkInitialized = true;
    } catch {
      activeToken = previousToken;
      sdkInitialized = false;
      return false;
    }
  }

  if (!capturing) {
    try {
      posthog.opt_in_capturing?.();
      capturing = true;
    } catch {
      return false;
    }
  }

  return true;
}

export function captureAnalytics(
  event: string,
  properties?: Record<string, string | number | boolean>,
): unknown {
  if (!ALLOWED_EVENTS.has(event)) return undefined;
  if (!ensureCapturing()) return undefined;

  try {
    // The SDK's `capture` returns the post-`before_send` capture result
    // (`CaptureResult | undefined`). Propagate it so callers can verify what
    // actually left the app; this only ever runs when consent is active.
    return posthog.capture?.(event, sanitizeProperties(event, properties));
  } catch {
    return undefined;
  }
}

export function syncAnalyticsUser(id: string | null): void {
  if (id === null) {
    currentUserId = null;
    if (sdkInitialized) {
      try {
        posthog.reset?.();
      } catch {
        // ignore SDK errors
      }
    }
    return;
  }

  const userId = sanitizeUserId(id);
  // An invalid value is ignored rather than treated as a logout, so a caller
  // accidentally passing an email cannot forge an identity or reset one.
  if (!userId) return;

  currentUserId = userId;
  if (!ensureCapturing()) return;

  try {
    posthog.identify?.(userId);
  } catch {
    // ignore SDK errors
  }
}
