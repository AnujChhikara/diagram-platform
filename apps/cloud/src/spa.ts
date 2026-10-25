import type { Env } from "./env.ts";
import { HttpError } from "./http.ts";

/**
 * The website is a single React app: one `index.html` and client routes. The Worker
 * decides what a request is before the asset server ever sees it, so page entry is
 * protected on the server and never depends on the client router.
 */
export const SHELL_PATH = "/index.html";

/** Where an unauthenticated visitor is sent when they ask for a signed-in page. */
export const DEFAULT_RETURN = "/editor";

/** Pages that anyone may open. */
export const PUBLIC_ROUTES = ["/", "/docs", "/agents", "/templates", "/integrations", "/pricing", "/privacy", "/support"];

/** Pages that need a signed-in account. */
export const PROTECTED_ROUTES = ["/editor", "/diagrams", "/teams", "/account", "/view"];

/** Old page names of the public pages: they move to the clean route. */
const PUBLIC_ALIASES: Record<string, string> = {
  "/index.html": "/",
  "/docs.html": "/docs",
  "/agents.html": "/agents",
};

/** Old page names of the signed-in pages: they still need an account first. */
const PROTECTED_ALIASES: Record<string, string> = {
  "/editor.html": "/editor",
  "/diagrams.html": "/diagrams",
  "/teams.html": "/teams",
  "/account.html": "/account",
};

export type PageRoute =
  /** Serve the app shell. `protected` pages need a signed-in account first. */
  | { kind: "shell"; path: string; protected: boolean }
  /** Send the browser to the clean route, keeping the query string. */
  | { kind: "redirect"; path: string; protected: boolean }
  /** Not a page: the asset server answers it. */
  | { kind: "asset" };

function normalize(pathname: string): string {
  const segments = pathname.split("/").filter(Boolean);
  return segments.length ? `/${segments.join("/")}` : "/";
}

/**
 * A path that is percent-encoded still names the same page (`/%65ditor` is `/editor`),
 * so the request is classified by its decoded name and cannot slip past the check.
 */
export function decodePath(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

export function pageRoute(pathname: string): PageRoute {
  const path = normalize(decodePath(pathname));
  const routePath = path.toLowerCase();
  if (PROTECTED_ROUTES.includes(routePath) || PROTECTED_ROUTES.some((route) => route !== "/" && routePath.startsWith(`${route}/`))) {
    return { kind: "shell", path, protected: true };
  }
  if (PUBLIC_ROUTES.includes(routePath)) return { kind: "shell", path, protected: false };
  const protectedAlias = PROTECTED_ALIASES[routePath];
  if (protectedAlias) return { kind: "redirect", path: protectedAlias, protected: true };
  const publicAlias = PUBLIC_ALIASES[routePath];
  if (publicAlias) return { kind: "redirect", path: publicAlias, protected: false };
  return { kind: "asset" };
}

/**
 * Only a same-origin path may be used as a sign-in return path, so a crafted link
 * cannot bounce somebody to another site after they sign in.
 */
export function safeReturnPath(value: string): string {
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return DEFAULT_RETURN;
  if (/[\u0000-\u0020\u007f]/.test(value)) return DEFAULT_RETURN;
  if (new URL(value, "https://return.invalid").origin !== "https://return.invalid") return DEFAULT_RETURN;
  return value;
}

/** The sign-in route the site already uses, with the page the visitor wanted. */
export function signInLocation(returnTo: string): string {
  return `/auth/google?return=${encodeURIComponent(safeReturnPath(returnTo))}`;
}

export function signInRedirect(returnTo: string): Response {
  return new Response(null, { status: 302, headers: { location: signInLocation(returnTo), "cache-control": "no-store" } });
}

export function canonicalRedirect(path: string, search: string): Response {
  return new Response(null, { status: 301, headers: { location: `${path}${search}`, "cache-control": "no-store" } });
}

/** The app shell, served for a page entry. */
export async function shellResponse(env: Env, request: Request, options: { private: boolean }): Promise<Response> {
  const url = new URL(request.url);
  const shell = await env.ASSETS.fetch(new URL(SHELL_PATH, url));
  if (!shell.ok) throw new HttpError(503, "the site is not built yet");
  const headers = new Headers(shell.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", options.private ? "no-store" : "no-cache");
  headers.delete("content-length");
  headers.delete("etag");
  const body: BodyInit | null = request.method === "HEAD" ? null : shell.body;
  return new Response(body, { status: 200, headers });
}
