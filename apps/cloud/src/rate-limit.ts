import { HttpError, json } from "./http.ts";

export type RateLimits = { API_RATE_LIMITER: RateLimit; EXPORT_RATE_LIMITER: RateLimit };

const API_PATHS = new Set(["/api/render", "/api/format", "/api/mermaid", "/api/import", "/api/import-mermaid"]);
const EXPORT_PATHS = new Set(["/api/file", "/api/png"]);

export async function limitPublicRequest(request: Request, env: RateLimits): Promise<Response | undefined> {
  const path = new URL(request.url).pathname;
  const api = request.method === "POST" && API_PATHS.has(path);
  const download = (request.method === "POST" && EXPORT_PATHS.has(path)) || (["GET", "HEAD"].includes(request.method) && /^\/s\/[\w-]{16,40}\.(?:svg|png)$/.test(path)) || (["GET", "HEAD"].includes(request.method) && /^\/api\/diagrams\/[\w-]{36}\/viewer\.png$/.test(path));
  if (!api && !download) return undefined;
  const limiter = download ? env.EXPORT_RATE_LIMITER : env.API_RATE_LIMITER;
  const { success } = await limiter.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" });
  return success ? undefined : json({ error: "too many requests; try again in a minute" }, 429, { "retry-after": "60" });
}

export type RequestLimits = RateLimits & { WRITE_RATE_LIMITER: RateLimit; AUTH_RATE_LIMITER: RateLimit };

/** Cheap IP guards run before session/token database lookups or request body parsing. */
export async function limitIncomingRequest(request: Request, env: RequestLimits): Promise<Response | undefined> {
  const path = new URL(request.url).pathname;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!/^\/(?:api|auth|mcp)(?:\/|$)/.test(path)) return undefined;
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
  const write = !["GET","HEAD","OPTIONS"].includes(request.method);
  const limiter = write ? env.WRITE_RATE_LIMITER : env.API_RATE_LIMITER;
  const result = await limiter.limit({ key: `account:${userId}` });
  if (!result.success) throw new HttpError(429, "too many account requests; try again in a minute",60);
}
