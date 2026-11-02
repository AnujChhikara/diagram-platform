import { HttpError, json } from "./http.ts";
import type { Env } from "./env.ts";
import { isAdminById, currentUser } from "./auth.ts";
import { bearerUser } from "./tokens.ts";

export type RateLimits = { API_RATE_LIMITER: RateLimit; EXPORT_RATE_LIMITER: RateLimit } & Partial<Env>;

const API_PATHS = new Set(["/api/render", "/api/format", "/api/mermaid", "/api/import", "/api/import-mermaid"]);
const EXPORT_PATHS = new Set(["/api/file", "/api/png"]);

const adminRequestCache = new WeakMap<Request, WeakMap<object, Promise<boolean>>>();

/** Resolve request identity once for both cheap and compute-specific IP guards. */
export function isVerifiedAdminRequest(request: Request, env: RateLimits): Promise<boolean> {
  if (!("DB" in env) || !env.DB || !("SESSION_SECRET" in env) || !env.SESSION_SECRET) return Promise.resolve(false);
  let byEnv = adminRequestCache.get(request);
  if (!byEnv) {
    byEnv = new WeakMap<object, Promise<boolean>>();
    adminRequestCache.set(request, byEnv);
  }
  const key = env as object;
  let result = byEnv.get(key);
  if (!result) {
    result = (async () => {
      try {
        const cookieUser = await currentUser(request, env as Env);
        if (cookieUser?.isAdmin) return true;
        return Boolean((await bearerUser(request, env as Env))?.isAdmin);
      } catch {
        return false;
      }
    })();
    byEnv.set(key, result);
  }
  return result;
}

export async function limitPublicRequest(request: Request, env: RateLimits): Promise<Response | undefined> {
  const path = new URL(request.url).pathname;
  const api = request.method === "POST" && API_PATHS.has(path);
  const download = (request.method === "POST" && EXPORT_PATHS.has(path)) || (["GET", "HEAD"].includes(request.method) && /^\/s\/[\w-]{16,40}\.(?:svg|png)$/.test(path)) || (["GET", "HEAD"].includes(request.method) && /^\/api\/diagrams\/[\w-]{36}\/viewer\.png$/.test(path));
  if (!api && !download) return undefined;
  // Verified admins are exempt from ordinary product IP guards (API/EXPORT frequency counters);
  // auth brute force, bytes/complexity/provider/resource caps remain enforced separately.
  if (await isVerifiedAdminRequest(request, env)) return undefined;
  const limiter = download ? env.EXPORT_RATE_LIMITER : env.API_RATE_LIMITER;
  const { success } = await limiter.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" });
  return success ? undefined : json({ error: "too many requests; try again in a minute" }, 429, { "retry-after": "60" });
}

export type RequestLimits = RateLimits & { WRITE_RATE_LIMITER: RateLimit; AUTH_RATE_LIMITER: RateLimit };

/** Auth guards always run; verified admins bypass product frequency counters. */
export async function limitIncomingRequest(request: Request, env: RequestLimits): Promise<Response | undefined> {
  const path = new URL(request.url).pathname;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!/^\/(?:api|auth|mcp)(?:\/|$)/.test(path)) return undefined;
  // Verified admins are exempt from ordinary product IP guards on non-auth routes.
  // Auth login guards remain always-on; route handlers retain resource caps.
  if (!path.startsWith("/auth/") && await isVerifiedAdminRequest(request, env)) return undefined;
  const result = await env.API_RATE_LIMITER.limit({ key: `http:${ip}` });
  if (!result.success) return json({ error: "too many requests; try again in a minute" },429,{"retry-after":"60"});
  if (path.startsWith("/auth/")) {
    const auth = await env.AUTH_RATE_LIMITER.limit({ key: `auth:${ip}` });
    if (!auth.success) return json({ error: "too many sign-in requests; try again in a minute" },429,{"retry-after":"60"});
  }
  return undefined;
}

/** Account keys cannot be bypassed by generating more tokens or changing workspaces. */
export async function enforceAccountRate(request: Request, env: RequestLimits, userId: string): Promise<void> {
  if (await isAdminById(env as unknown as Env, userId)) return;
  const write = !["GET","HEAD","OPTIONS"].includes(request.method);
  const limiter = write ? env.WRITE_RATE_LIMITER : env.API_RATE_LIMITER;
  const result = await limiter.limit({ key: `account:${userId}` });
  if (!result.success) throw new HttpError(429, "too many account requests; try again in a minute",60);
}
