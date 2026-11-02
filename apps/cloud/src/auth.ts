import { safeReturnPath } from "./spa.ts";
import { base64url, fromBase64url, randomToken, sha256, sign, unsign } from "./crypto.ts";
import type { Env, User } from "./env.ts";
import { HttpError, cookie, isLocal, readBody, readCookie, redirect, sameOrigin } from "./http.ts";

import { adminLoginIpKey, checkAdminLoginLock, recordAdminLoginFailure, clearAdminLoginFailures } from "./admin-login-limit.ts";

const SESSION_COOKIE = "dg_session";
const STATE_COOKIE = "dg_oauth";
const SESSION_DAYS = 30;
const SESSION_SECONDS = SESSION_DAYS * 24 * 60 * 60;
const STATE_SECONDS = 10 * 60;
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const GOOGLE_TIMEOUT_MS = 10_000;
const DEV_SUBJECT = "dev:local";
const DEV_EMAIL = "dev@localhost";
const ADMIN_SUBJECT_PREFIX = "dg-admin:";

type OAuthState = { state: string; verifier: string; returnTo: string; expires: number };
type GoogleClaims = { iss?: string; aud?: string; sub?: string; email?: string; email_verified?: boolean; name?: string; picture?: string; exp?: number };
type UserRow = { id: string; email: string; name: string | null; avatar_url: string | null; google_sub: string; admin_fingerprint: string | null };
const currentUserCache = new WeakMap<Request, WeakMap<Env, Promise<User | undefined>>>();

function secure(env: Env): boolean {
  return env.APP_URL.startsWith("https://");
}

function safeReturn(value: unknown): string {
  return safeReturnPath(typeof value === "string" ? value : "");
}

export function googleConfigured(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function adminConfigured(env: Env): boolean {
  return Boolean(env.ADMIN_EMAIL?.trim() && env.ADMIN_PASSWORD);
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function adminSubject(env: Env): string {
  const normalized = normalizeEmail(env.ADMIN_EMAIL ?? "");
  // Keep the user identity stable across credential rotations so existing data
  // remains attached to the administrator. Session/token fingerprints below
  // independently revoke authority when credentials or the session secret change.
  return `${ADMIN_SUBJECT_PREFIX}${normalized}`;
}

export async function adminFingerprint(env: Env): Promise<string> {
  const normalized = normalizeEmail(env.ADMIN_EMAIL ?? "");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SESSION_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`admin:${normalized}:${env.ADMIN_PASSWORD ?? ""}`));
  return base64url(signature);
}

function adminEmail(env: Env): string {
  return normalizeEmail(env.ADMIN_EMAIL ?? "");
}

export async function isAdmin(env: Env, user: User | undefined): Promise<boolean> {
  return Boolean(user && await isAdminById(env, user.id));
}

export async function isAdminById(env: Env, userId: string): Promise<boolean> {
  if (!adminConfigured(env)) return false;
  const row = await env.DB.prepare("SELECT google_sub FROM users WHERE id = ?").bind(userId).first<{ google_sub: string }>();
  return row?.google_sub === adminSubject(env);
}

function devLoginAllowed(env: Env, url: URL): boolean {
  return !googleConfigured(env) && isLocal(url) && isLocal(new URL(env.APP_URL));
}

export function currentUser(request: Request, env: Env): Promise<User | undefined> {
  let byEnv = currentUserCache.get(request);
  if (!byEnv) {
    byEnv = new WeakMap<Env, Promise<User | undefined>>();
    currentUserCache.set(request, byEnv);
  }
  let result = byEnv.get(env);
  if (!result) {
    result = resolveCurrentUser(request, env);
    byEnv.set(env, result);
  }
  return result;
}

async function resolveCurrentUser(request: Request, env: Env): Promise<User | undefined> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return undefined;
  const row = await env.DB.prepare(
    "SELECT users.id, users.email, users.name, users.avatar_url, users.google_sub, admin_session_credentials.fingerprint AS admin_fingerprint FROM sessions JOIN users ON users.id = sessions.user_id LEFT JOIN admin_session_credentials ON admin_session_credentials.session_id = sessions.id WHERE sessions.id = ? AND sessions.expires_at > ?",
  )
    .bind(await sha256(token), Date.now())
    .first<UserRow>();
  if (!row) return undefined;
  if (row.google_sub?.startsWith(ADMIN_SUBJECT_PREFIX)) {
    if (!adminConfigured(env) || row.google_sub !== adminSubject(env) || row.admin_fingerprint !== await adminFingerprint(env)) return undefined;
    return { id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url, isAdmin: true };
  }
  // The earlier draft used `admin:<email>:<credential HMAC>` as its subject.
  // Never let those sessions fall through as ordinary users during upgrade.
  if (row.google_sub?.startsWith("admin:")) return undefined;
  return { id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url, isAdmin: false };
}

export async function requireUser(request: Request, env: Env): Promise<User> {
  const user = await currentUser(request, env);
  if (!user) throw new HttpError(401, "sign in to do this");
  return user;
}

async function startSession(env: Env, userId: string, fingerprint: string | null = null): Promise<string> {
  const token = randomToken();
  const now = Date.now();
  const sessionId = await sha256(token);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .bind(sessionId, userId, now, now + SESSION_SECONDS * 1000),
    ...(fingerprint ? [env.DB.prepare("INSERT INTO admin_session_credentials (session_id, fingerprint) VALUES (?, ?)").bind(sessionId, fingerprint)] : []),
  ]);
  return cookie(SESSION_COOKIE, token, { maxAge: SESSION_SECONDS, secure: secure(env) });
}

async function upsertUser(env: Env, profile: { sub: string; email: string; name: string | null; picture: string | null }): Promise<string> {
  const now = Date.now();
  const row = await env.DB.prepare(
    "INSERT INTO users (id, google_sub, email, name, avatar_url, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, avatar_url = excluded.avatar_url, last_login_at = excluded.last_login_at RETURNING id",
  )
    .bind(crypto.randomUUID(), profile.sub, profile.email, profile.name, profile.picture, now, now)
    .first<{ id: string }>();
  if (!row) throw new HttpError(500, "could not save the user");
  return row.id;
}

function signInPage(returnTo: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in · dg</title>
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#fbfbfa;color:#111318}@media (prefers-color-scheme:dark){body{background:#0c0d10;color:#eceef1}}form{display:grid;gap:14px;max-width:340px;padding:28px;border:1px solid #8884;border-radius:12px}p{margin:0;color:#8a909a;font-size:14px}button{height:40px;border:0;border-radius:8px;background:#3346d3;color:#fff;font:inherit;font-weight:600;cursor:pointer}</style></head>
<body><form method="post" action="/auth/dev"><strong>Local sign-in</strong><p>Google sign-in isn't configured, so on this machine you can continue as a local developer account.</p><input type="hidden" name="return" value="${returnTo.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}"><button type="submit">Continue as ${DEV_EMAIL}</button></form></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export async function beginGoogle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const returnTo = safeReturn(url.searchParams.get("return"));
  if (devLoginAllowed(env, url)) return signInPage(returnTo);
  if (!googleConfigured(env)) throw new HttpError(503, "Google sign-in is not configured");
  const verifier = randomToken(48);
  const state: OAuthState = { state: randomToken(), verifier, returnTo, expires: Date.now() + STATE_SECONDS * 1000 };
  const challenge = base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const target = new URL(GOOGLE_AUTH_URL);
  target.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: `${env.APP_URL}/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state: state.state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  const signed = await sign(base64url(new TextEncoder().encode(JSON.stringify(state))), env.SESSION_SECRET);
  return redirect(target.toString(), [cookie(STATE_COOKIE, signed, { maxAge: STATE_SECONDS, secure: secure(env), path: "/auth" })]);
}

async function readState(request: Request, env: Env): Promise<OAuthState> {
  const raw = readCookie(request, STATE_COOKIE);
  const value = raw ? await unsign(raw, env.SESSION_SECRET) : undefined;
  if (!value) throw new HttpError(400, "the sign-in attempt expired; try again");
  const state = JSON.parse(new TextDecoder().decode(fromBase64url(value))) as OAuthState;
  if (state.expires < Date.now()) throw new HttpError(400, "the sign-in attempt expired; try again");
  return state;
}

function claimsOf(idToken: string): GoogleClaims {
  const payload = idToken.split(".")[1];
  if (!payload) throw new HttpError(502, "Google returned an unreadable token");
  return JSON.parse(new TextDecoder().decode(fromBase64url(payload))) as GoogleClaims;
}

export async function finishGoogle(request: Request, env: Env): Promise<Response> {
  if (!googleConfigured(env)) throw new HttpError(503, "Google sign-in is not configured");
  const url = new URL(request.url);
  const state = await readState(request, env);
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("state") !== state.state) throw new HttpError(400, "the sign-in response did not match; try again");
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${env.APP_URL}/auth/google/callback`,
      grant_type: "authorization_code",
      code_verifier: state.verifier,
    }),
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
  });
  if (!response.ok) throw new HttpError(502, "Google did not accept the sign-in");
  const { id_token: idToken } = (await response.json()) as { id_token?: string };
  if (!idToken) throw new HttpError(502, "Google returned no identity");
  const claims = claimsOf(idToken);
  const valid =
    GOOGLE_ISSUERS.has(claims.iss ?? "") && claims.aud === env.GOOGLE_CLIENT_ID && (claims.exp ?? 0) * 1000 > Date.now() && claims.email_verified === true;
  if (!valid || !claims.sub || !claims.email) throw new HttpError(403, "this Google account can't be used to sign in");
  const userId = await upsertUser(env, { sub: claims.sub, email: claims.email, name: claims.name ?? null, picture: claims.picture ?? null });
  return redirect(state.returnTo, [await startSession(env, userId), cookie(STATE_COOKIE, "", { maxAge: 0, secure: secure(env), path: "/auth" })]);
}

export async function devLogin(request: Request, env: Env): Promise<Response> {
  if (!devLoginAllowed(env, new URL(request.url))) throw new HttpError(404, "not found");
  sameOrigin(request, env);
  const form = new URLSearchParams(new TextDecoder().decode(await readBody(request, 16 * 1024)));
  const userId = await upsertUser(env, { sub: DEV_SUBJECT, email: DEV_EMAIL, name: "Local developer", picture: null });
  return redirect(safeReturn(String(form.get("return") ?? "")), [await startSession(env, userId)]);
}

async function timingSafeEqual(left: string, right: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [aBuf, bBuf] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right)),
  ]);
  const a = new Uint8Array(aBuf);
  const b = new Uint8Array(bBuf);
  let result = 0;
  for (let i = 0; i < a.byteLength; i++) result |= a[i]! ^ b[i]!;
  return result === 0;
}

function readCredentials(body: Uint8Array, contentType: string): { email: string; password: string } {
  const text = new TextDecoder().decode(body);
  if (contentType.includes("application/json")) {
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { throw new HttpError(400, "body is not valid JSON"); }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new HttpError(400, "expected a JSON object");
    const record = parsed as Record<string, unknown>;
    if (typeof record.email !== "string" || typeof record.password !== "string") throw new HttpError(400, "email and password are required");
    return { email: record.email, password: record.password };
  }
  const form = new URLSearchParams(text);
  const email = form.get("email");
  const password = form.get("password");
  if (typeof email !== "string" || typeof password !== "string") throw new HttpError(400, "email and password are required");
  return { email, password };
}

export async function adminLogin(request: Request, env: Env): Promise<Response> {
  if (!adminConfigured(env)) throw new HttpError(404, "not found");
  sameOrigin(request, env);
  const body = await readBody(request, 16 * 1024);
  const contentType = request.headers.get("content-type") ?? "";
  const { email, password } = readCredentials(body, contentType);
  const ipKey = await adminLoginIpKey(request, env);
  await checkAdminLoginLock(env, ipKey);
  const normalizedEmail = normalizeEmail(email);
  const emailOk = await timingSafeEqual(normalizedEmail, adminEmail(env));
  const passwordOk = await timingSafeEqual(password, env.ADMIN_PASSWORD ?? "");
  if (!(emailOk && passwordOk)) {
    await recordAdminLoginFailure(env, ipKey);
    throw new HttpError(401, "invalid email or password");
  }
  // Only the configured admin subject is authoritative; an OAuth account with the
  // same email has a different subject and is never promoted.
  await clearAdminLoginFailures(env, ipKey);
  await checkAdminLoginLock(env, ipKey);
  const fingerprint = await adminFingerprint(env);
  const userId = await upsertUser(env, { sub: adminSubject(env), email: adminEmail(env), name: "Administrator", picture: null });
  const returnTo = contentType.includes("application/json")
    ? safeReturn((() => { try { const parsed: unknown = JSON.parse(new TextDecoder().decode(body)); return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? ((parsed as Record<string, unknown>).returnTo ?? (parsed as Record<string, unknown>).return) : null; } catch { return null; } })())
    : safeReturn(new URLSearchParams(new TextDecoder().decode(body)).get("return"));
  return redirect(returnTo, [await startSession(env, userId, fingerprint)]);
}

export function adminLoginPage(env: Env): Response {
  if (!adminConfigured(env)) throw new HttpError(404, "not found");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Admin sign in · dg</title>
<style>*,*::before,*::after{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f7f7f5;color:#17191f}.card{width:min(100%,400px);padding:32px;border:1px solid #dfe1e6;border-radius:16px;background:#fff;box-shadow:0 12px 40px #1720330d}h1{margin:0;font-size:24px;letter-spacing:-.035em}p{margin:8px 0 24px;color:#646b78;font-size:14px;line-height:1.5}form{display:grid;gap:16px}label{display:grid;gap:8px;font-size:14px;font-weight:600}input{width:100%;height:44px;padding:0 12px;border:1px solid #cdd1d9;border-radius:8px;background:#fff;color:#17191f;font:inherit}input:focus-visible,button:focus-visible{outline:3px solid #6174ee;outline-offset:2px}button{height:44px;margin-top:4px;border:0;border-radius:8px;background:#3346d3;color:#fff;font:inherit;font-weight:650;cursor:pointer}button:hover{background:#2839bf}@media(prefers-color-scheme:dark){body{background:#0d0f13;color:#eceef2}.card{background:#15181e;border-color:#30343c;box-shadow:0 12px 40px #0005}p{color:#a3a9b5}input{background:#101217;color:#eceef2;border-color:#424752}}</style></head><body>
<main class="card"><h1>Admin sign in</h1><p>Sign in to your dg administrator account.</p><form method="post" action="/auth/login" autocomplete="on">
<label for="email">Email address<input id="email" name="email" type="email" autocomplete="username" required></label>
<label for="password">Password<input id="password" name="password" type="password" autocomplete="current-password" required></label>
<input type="hidden" name="return" value="/editor"><button type="submit">Sign in</button></form></main></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
export async function logout(request: Request, env: Env): Promise<Response> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256(token)).run();
  return new Response(null, { status: 204, headers: { "set-cookie": cookie(SESSION_COOKIE, "", { maxAge: 0, secure: secure(env) }) } });
}
