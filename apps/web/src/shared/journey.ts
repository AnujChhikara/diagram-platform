/**
 * The journey instrumentation on top of the analytics core (`shared/analytics.ts`,
 * owned separately). Everything a route, page or shared helper needs to capture a
 * `dg_*` event lives here, so that:
 *
 * - event names and prop values stay a tight, documented catalog (docs/product/analytics-events.md);
 * - nothing sensitive is ever put into a prop: routes are reduced to named static
 *   pages, diagram kinds come from the language itself, failures become a small
 *   reason enum, and raw URLs, query strings, file names, diagram text and error
 *   text never travel;
 * - "saved" means a confirmed server write, never the initiation of one, and
 *   nothing fires per keystroke.
 */
import { captureAnalytics } from "./analytics.ts";
import { DIAGRAM_KINDS } from "./dg-language.ts";

/** The static pages of the app, as honest generic names. Dynamic, token-bearing
 * paths never get a page view (`journeyRoute` answers `null` for them). */
export type JourneyRoute =
  | "home"
  | "editor"
  | "docs"
  | "agents"
  | "diagrams"
  | "teams"
  | "account"
  | "templates"
  | "integrations"
  | "pricing"
  | "privacy"
  | "support";

/** Kept as plain literals so the table is auditable; `journey.test.ts` checks
 * that every entry of `app/paths.ts` still resolves, so the two cannot drift. */
const ROUTES: ReadonlyArray<readonly [pattern: string, route: JourneyRoute]> = [
  ["/", "home"],
  ["/editor", "editor"],
  ["/docs", "docs"],
  ["/agents", "agents"],
  ["/diagrams", "diagrams"],
  ["/teams", "teams"],
  ["/account", "account"],
  ["/templates", "templates"],
  ["/integrations", "integrations"],
  ["/pricing", "pricing"],
  ["/privacy", "privacy"],
  ["/support", "support"],
];

/** Static page name for a pathname, or `null` when the path is anything that
 * carries an id, a token, a legacy alias, a file name or is simply unknown. */
export function journeyRoute(pathname: string): JourneyRoute | null {
  for (const [pattern, route] of ROUTES) if (pattern === pathname) return route;
  return null;
}

/** What a `dg_export_*` event may name as its format. Values are the editor
 * export-menu tokens, plus the preset dialog's formats. */
export type ExportFormat = "png" | "png-dark" | "jpeg" | "pdf" | "svg" | "copy-svg" | "mermaid" | "mermaid-file" | "source" | "docs" | "markdown";

/** Map an editor export action to its bounded format, or `null` when the action
 * is not an export at all (sharing) or is unknown. */
export function exportFormat(kind: string): ExportFormat | null {
  switch (kind) {
    case "png":
    case "png-dark":
    case "jpeg":
    case "pdf":
    case "svg":
    case "copy-svg":
    case "mermaid":
    case "mermaid-file":
    case "source":
    case "docs":
    case "markdown":
      return kind;
    default:
      return null;
  }
}

/** Why a cloud save failed, as a small enum. Server messages are never sent. */
export type SaveFailureReason = "auth" | "allowance" | "conflict" | "rate_limited" | "server" | "rejected" | "network";

export function saveFailureReason(error: unknown): SaveFailureReason {
  const status = typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status?: unknown }).status)
    : NaN;
  if (Number.isInteger(status) && status >= 400) {
    if (status === 401 || status === 403) return "auth";
    if (status === 402) return "allowance";
    if (status === 409) return "conflict";
    if (status === 429) return "rate_limited";
    if (status >= 500) return "server";
    return "rejected";
  }
  return "network";
}

/** The diagram kind of a source document: the first non-comment line's first
 * word, kept only when it names a real dg kind. Module files and drafts without
 * a header answer `null` and produce no event. */
export function diagramKind(source: string): string | null {
  const header = source.split("\n").find((line) => {
    const text = line.trim();
    return text !== "" && !text.startsWith("#");
  });
  const word = header?.trim().split(/\s+/)[0] ?? "";
  return kindValue(word);
}

/** Validate a kind value that already looks like one (server field, dialog
 * select, import result). */
export function kindValue(kind: string): string | null {
  return DIAGRAM_KINDS.includes(kind) ? kind : null;
}

export type AgentSetupAction = "token_created" | "instructions_copied" | "server_url_copied";

const SIGN_IN_PENDING_KEY = "dg:sign-in-pending";

/** Remember, across the OAuth redirect, that a sign-in was started here.
 * Only a page-view marker is stored; never who it is for. */
export function markSignInStarted(): void {
  trackSignInStarted();
  try { sessionStorage.setItem(SIGN_IN_PENDING_KEY, String(Date.now())); } catch { /* storage can be unavailable */ }
}

/** Whether a sign-in started in this tab came back signed-in. Consumes the marker. */
export function takeSignInFlag(): boolean {
  try {
    const pending = sessionStorage.getItem(SIGN_IN_PENDING_KEY) !== null;
    sessionStorage.removeItem(SIGN_IN_PENDING_KEY);
    return pending;
  } catch {
    return false;
  }
}

/** The sign-in attempt is over without a success (abandoned or signed-out). */
export function clearSignInFlag(): void {
  try { sessionStorage.removeItem(SIGN_IN_PENDING_KEY); } catch { /* storage can be unavailable */ }
}

/** Every tracker below is a thin, typed alias over the core `captureAnalytics`,
 * so the dictionary and the call sites stay in sync. The core alone decides
 * whether consent allows sending; here we only shape honest props. */
export function trackPageView(route: JourneyRoute): void {
  captureAnalytics("dg_page_view", { route });
}

export function trackEditorOpened(): void {
  captureAnalytics("dg_editor_opened");
}

export function trackSignInStarted(): void {
  captureAnalytics("dg_sign_in_started");
}

export function trackSignInSucceeded(): void {
  captureAnalytics("dg_sign_in_succeeded");
}

export function trackDiagramCreated(kind: string): void {
  const value = kindValue(kind);
  if (value) captureAnalytics("dg_diagram_created", { kind: value });
}

export function trackDiagramSaved(kind: string): void {
  const value = kindValue(kind);
  if (value) captureAnalytics("dg_diagram_saved", { kind: value });
}

export function trackSaveFailure(reason: SaveFailureReason): void {
  captureAnalytics("dg_diagram_save_failed", { reason });
}

export function trackExportStarted(format: ExportFormat): void {
  captureAnalytics("dg_export_started", { format });
}

export function trackExportSucceeded(format: ExportFormat): void {
  captureAnalytics("dg_export_succeeded", { format });
}

export function trackExportFailed(format: ExportFormat): void {
  captureAnalytics("dg_export_failed", { format });
}

export function trackAgentSetup(action: AgentSetupAction): void {
  captureAnalytics("dg_agent_setup", { action });
}
