import { randomToken, sha256 } from "./crypto.ts";
import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";

export const TOKEN_PREFIX = "dg_";
export const MAX_TOKENS_PER_USER = 20;
const TOKEN_NAME = /^[\w .,()-]{1,60}$/;
const SHOWN_PREFIX_LENGTH = 10;
const TOUCH_EVERY_MS = 5 * 60 * 1000;

export type TokenSummary = { id: string; name: string; prefix: string; createdAt: number; lastUsedAt: number | null };

type TokenRow = { id: string; name: string; prefix: string; created_at: number; last_used_at: number | null };

type BearerRow = { token_id: string; last_used_at: number | null; id: string; email: string; name: string | null; avatar_url: string | null };

function summary(row: TokenRow): TokenSummary {
  return { id: row.id, name: row.name, prefix: row.prefix, createdAt: row.created_at, lastUsedAt: row.last_used_at };
}

export function readTokenName(value: unknown): string {
  if (typeof value !== "string" || !TOKEN_NAME.test(value.trim())) throw new HttpError(400, "give the token a name of up to 60 letters, digits or spaces, for example Claude Code on my laptop");
  return value.trim();
}

export async function listTokens(env: Env, user: User): Promise<TokenSummary[]> {
  const { results } = await env.DB.prepare("SELECT id, name, prefix, created_at, last_used_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC").bind(user.id).all<TokenRow>();
  return results.map(summary);
}

export async function createToken(env: Env, user: User, name: string): Promise<TokenSummary & { token: string }> {
  const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM api_tokens WHERE user_id = ?").bind(user.id).first<{ total: number }>();
  if ((count?.total ?? 0) >= MAX_TOKENS_PER_USER) throw new HttpError(409, `you can have up to ${MAX_TOKENS_PER_USER} tokens; revoke one first`);
  const token = `${TOKEN_PREFIX}${randomToken(32)}`;
  const row: TokenRow = { id: crypto.randomUUID(), name, prefix: token.slice(0, SHOWN_PREFIX_LENGTH), created_at: Date.now(), last_used_at: null };
  try {
    await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(row.id, user.id, row.name, await sha256(token), row.prefix, row.created_at)
      .run();
  } catch (error) {
    if (String(error).includes("security:token-limit")) throw new HttpError(409, `you can have up to ${MAX_TOKENS_PER_USER} tokens; revoke one first`);
    throw error;
  }
  return { ...summary(row), token };
}

export async function revokeToken(env: Env, user: User, id: string): Promise<void> {
  const result = await env.DB.prepare("DELETE FROM api_tokens WHERE id = ? AND user_id = ?").bind(id, user.id).run();
  if (!result.meta.changes) throw new HttpError(404, "token not found");
}

export async function bearerUser(request: Request, env: Env): Promise<User | undefined> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(dg_[\w-]+)$/i.exec(header.trim());
  if (!match) return undefined;
  const row = await env.DB.prepare(
    "SELECT api_tokens.id AS token_id, api_tokens.last_used_at, users.id, users.email, users.name, users.avatar_url FROM api_tokens JOIN users ON users.id = api_tokens.user_id WHERE api_tokens.token_hash = ?",
  )
    .bind(await sha256(match[1]!))
    .first<BearerRow>();
  if (!row) return undefined;
  const now = Date.now();
  if (row.last_used_at === null || now - row.last_used_at > TOUCH_EVERY_MS) {
    await env.DB.prepare("UPDATE api_tokens SET last_used_at = ? WHERE id = ?").bind(now, row.token_id).run();
  }
  return { id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url };
}
