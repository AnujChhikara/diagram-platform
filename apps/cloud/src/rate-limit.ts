import { json } from "./http.ts";

export type RateLimits = { API_RATE_LIMITER: RateLimit; EXPORT_RATE_LIMITER: RateLimit };

const API_PATHS = new Set(["/api/render", "/api/format", "/api/mermaid", "/api/import", "/api/import-mermaid"]);
const EXPORT_PATHS = new Set(["/api/file", "/api/png"]);

export async function limitPublicRequest(request: Request, env: RateLimits): Promise<Response | undefined> {
  const path = new URL(request.url).pathname;
  const api = request.method === "POST" && API_PATHS.has(path);
  const download = (request.method === "POST" && EXPORT_PATHS.has(path)) || (request.method === "GET" && /^\/s\/[\w-]{16,40}\.(?:svg|png)$/.test(path));
  if (!api && !download) return undefined;
  const limiter = download ? env.EXPORT_RATE_LIMITER : env.API_RATE_LIMITER;
  const { success } = await limiter.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" });
  return success ? undefined : json({ error: "too many requests; try again in a minute" }, 429, { "retry-after": "60" });
}
