import { safeReturnPath } from "./spa.ts";
import { base64url, fromBase64url, randomToken, sha256, sign, unsign } from "./crypto.ts";
import type { Env, User } from "./env.ts";
import { HttpError, cookie, isLocal, readBody, readCookie, redirect, sameOrigin } from "./http.ts";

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

type OAuthState = { state: string; verifier: string; returnTo: string; expires: number };
type GoogleClaims = { iss?: string; aud?: string; sub?: string; email?: string; email_verified?: boolean; name?: string; picture?: string; exp?: number };
type UserRow = { id: string; email: string; name: string | null; avatar_url: string | null };

function secure(env: Env): boolean {
  return env.APP_URL.startsWith("https://");
}

function safeReturn(value: string | null): string {
  return safeReturnPath(value ?? "");
}

export function googleConfigured(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

function devLoginAllowed(env: Env, url: URL): boolean {
  return !googleConfigured(env) && isLocal(url) && isLocal(new URL(env.APP_URL));
}

export async function currentUser(request: Request, env: Env): Promise<User | undefined> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return undefined;
  const row = await env.DB.prepare(
    "SELECT users.id, users.email, users.name, users.avatar_url FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.id = ? AND sessions.expires_at > ?",
  )
    .bind(await sha256(token), Date.now())
    .first<UserRow>();
  return row ? { id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url } : undefined;
}

export async function requireUser(request: Request, env: Env): Promise<User> {
  const user = await currentUser(request, env);
  if (!user) throw new HttpError(401, "sign in to do this");
  return user;
}

async function startSession(env: Env, userId: string): Promise<string> {
  const token = randomToken();
  const now = Date.now();
  await env.DB.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(token), userId, now, now + SESSION_SECONDS * 1000)
    .run();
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

export async function logout(request: Request, env: Env): Promise<Response> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256(token)).run();
  return new Response(null, { status: 204, headers: { "set-cookie": cookie(SESSION_COOKIE, "", { maxAge: 0, secure: secure(env) }) } });
}
