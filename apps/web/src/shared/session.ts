import type { Account } from "./cloud.ts";

/**
 * The session is deliberately a small union instead of a bag of booleans.
 *
 * `local` is only ever returned when the server explicitly says it has no
 * accounts (`{ cloud: false }`, the Node API). A failed, broken or malformed
 * answer is `error`: it must never be mistaken for a signed-out local server,
 * because that would silently downgrade a cloud account to a browser-only
 * session.
 */
export type Session =
  | { kind: "local"; user: null; google: false }
  | { kind: "cloud"; user: Account | null; google: boolean; v1?: boolean; layoutOptimizer?: boolean }
  | { kind: "error"; message: string };

export class SessionError extends Error {}

function isAccount(value: unknown): value is Account {
  if (typeof value !== "object" || value === null) return false;
  const account = value as { id?: unknown; email?: unknown };
  return typeof account.id === "string" && account.id !== "" && typeof account.email === "string" && account.email !== "";
}

export async function fetchSession(signal?: AbortSignal): Promise<Session> {
  let response: Response;
  try {
    response = await fetch("/api/me", { credentials: "same-origin", headers: { accept: "application/json" }, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new SessionError("could not reach the server");
  }
  if (!response.ok) throw new SessionError(`could not check the sign-in (${response.status})`);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new SessionError("the server sent an unreadable answer");
  }
  if (typeof body !== "object" || body === null) throw new SessionError("the server sent an unreadable answer");
  const { cloud, user, google, v1, layoutOptimizer } = body as { cloud?: unknown; user?: unknown; google?: unknown; v1?: unknown; layoutOptimizer?: unknown };
  if (cloud === false) return { kind: "local", user: null, google: false };
  if (cloud !== true) throw new SessionError("the server did not say whether it has accounts");
  if (user !== null && !isAccount(user)) throw new SessionError("the server sent an unreadable account");
  return { kind: "cloud", user: user === undefined || user === null ? null : user, google: google === true, ...(typeof v1 === "boolean" ? { v1 } : {}), ...(typeof layoutOptimizer === "boolean" ? { layoutOptimizer } : {}) };
}

/** The address to come back to after signing in: path, query and hash. */
export function signInUrl(returnTo?: string): string {
  const target = returnTo ?? `${location.pathname}${location.search}${location.hash}`;
  return `/auth/google?return=${encodeURIComponent(target)}`;
}
