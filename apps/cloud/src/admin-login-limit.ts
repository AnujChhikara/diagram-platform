import { sign } from "./crypto.ts";
import type { Env } from "./env.ts";
import { HttpError } from "./http.ts";

export const ADMIN_LOGIN_MAX_FAILURES = 3;
export const ADMIN_LOGIN_LOCK_MS = 7 * 24 * 60 * 60 * 1000;

export async function adminLoginIpKey(request: Request, env: Env): Promise<string> {
  // Cloudflare supplies this header at the edge. Never trust X-Forwarded-For.
  // Local development (without the edge header) shares one local IP bucket.
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const signed = await sign(`admin-login-ip:${ip}`, env.SESSION_SECRET);
  return signed.slice(signed.lastIndexOf(".") + 1);
}

function locked(until: number, now: number): never {
  throw new HttpError(429, "Admin login is locked for this IP after 3 incorrect attempts. Try again after " + new Date(until).toISOString() + ".", Math.max(1, Math.ceil((until - now) / 1000)));
}

export async function checkAdminLoginLock(env: Env, key: string): Promise<void> {
  const row = await env.DB.prepare("SELECT locked_until FROM admin_login_attempts WHERE ip_hash = ?").bind(key).first<{ locked_until: number }>();
  const now = Date.now();
  if (row && row.locked_until > now) locked(row.locked_until, now);
}

export async function recordAdminLoginFailure(env: Env, key: string): Promise<void> {
  const now = Date.now();
  const until = now + ADMIN_LOGIN_LOCK_MS;
  // One atomic UPSERT prevents concurrent attempts from losing failure counts.
  const row = await env.DB.prepare(`INSERT INTO admin_login_attempts (ip_hash, failures, locked_until, expires_at)
    VALUES (?, 1, 0, ?)
    ON CONFLICT(ip_hash) DO UPDATE SET
      failures = CASE WHEN expires_at <= ? THEN 1 ELSE MIN(failures + 1, 3) END,
      locked_until = CASE WHEN locked_until > ? THEN locked_until WHEN expires_at <= ? THEN 0 WHEN failures + 1 >= 3 THEN ? ELSE 0 END,
      expires_at = CASE WHEN locked_until > ? THEN expires_at WHEN expires_at <= ? OR failures + 1 >= 3 THEN ? ELSE expires_at END
    RETURNING locked_until`).bind(key, until, now, now, now, until, now, now, until).first<{ locked_until: number }>();
  await env.DB.prepare("DELETE FROM admin_login_attempts WHERE expires_at <= ? AND ip_hash <> ?").bind(now, key).run();
  if (row && row.locked_until > now) locked(row.locked_until, now);
}

export async function clearAdminLoginFailures(env: Env, key: string): Promise<void> {
  // Do not clear a lock another in-flight request has just established.
  await env.DB.prepare("DELETE FROM admin_login_attempts WHERE ip_hash = ? AND locked_until <= ?").bind(key, Date.now()).run();
}
