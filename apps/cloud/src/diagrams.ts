import { moveFile } from "@dg/core/portable";
import { randomToken } from "./crypto.ts";
import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";
import { requireRole, roleIn, type Need, type Role } from "./spaces.ts";

export const MAX_SOURCE_BYTES = 256 * 1024;
export const MAX_DIAGRAMS_PER_SPACE = 500;
export const KEEP_VERSIONS = 50;
const COALESCE_MS = 2 * 60 * 1000;
const NAME = /^(?:[A-Za-z0-9][\w.-]{0,40}\/){0,4}[A-Za-z0-9][\w.-]{0,78}\.dg$/;
const HEADER = /^\s*([a-z][a-z0-9]*)(?:\s+"([^"]*)")?/;

export type DiagramRow = {
  id: string;
  user_id: string;
  space: string;
  name: string;
  kind: string;
  title: string | null;
  version: number;
  size: number;
  share_token: string | null;
  created_at: number;
  updated_at: number;
};

export type DiagramSummary = { id: string; name: string; kind: string; title: string | null; version: number; size: number; shared: boolean; updatedAt: number; space: string };

export function summary(row: DiagramRow): DiagramSummary {
  return { id: row.id, name: row.name, kind: row.kind, title: row.title, version: row.version, size: row.size, shared: row.share_token !== null, updatedAt: row.updated_at, space: row.space };
}

export function sourceKey(row: Pick<DiagramRow, "user_id" | "id">, version: number): string {
  return `users/${row.user_id}/diagrams/${row.id}/v${version}.dg`;
}

export function renderKey(diagramId: string, version: number): string {
  return `renders/${diagramId}/v${version}.svg`;
}

export function thumbKey(diagramId: string): string {
  return `renders/${diagramId}/thumb.png`;
}

export function diagramHeader(source: string): { kind: string; title: string | null } {
  const line = source.split("\n").find((text) => text.trim() !== "" && !text.trim().startsWith("#")) ?? "";
  const match = HEADER.exec(line);
  return { kind: match?.[1] ?? "unknown", title: match?.[2] ?? null };
}

export function readName(value: unknown): string {
  if (typeof value !== "string" || !NAME.test(value) || value.split("/").some((part) => part.startsWith("."))) {
    throw new HttpError(400, "name must look like my-diagram.dg or folder/my-diagram.dg (letters, digits, dot, dash or underscore)");
  }
  return value;
}

export function readSource(value: unknown): string {
  if (typeof value !== "string") throw new HttpError(400, "source must be text");
  if (new TextEncoder().encode(value).length > MAX_SOURCE_BYTES) throw new HttpError(413, "source is larger than 256 KB");
  return value;
}

export async function access(env: Env, user: User, id: string, need: Need): Promise<DiagramRow & { role: Role }> {
  const row = await env.DB.prepare("SELECT * FROM diagrams WHERE id = ?").bind(id).first<DiagramRow>();
  const role = row ? await roleIn(env, user, row.space) : undefined;
  if (!row || !role) throw new HttpError(404, "diagram not found");
  await requireRole(env, user, row.space, need);
  return { ...row, role };
}

async function byId(env: Env, id: string): Promise<DiagramRow> {
  const row = await env.DB.prepare("SELECT * FROM diagrams WHERE id = ?").bind(id).first<DiagramRow>();
  if (!row) throw new HttpError(404, "diagram not found");
  return row;
}

async function readObject(env: Env, key: string): Promise<string> {
  const object = await env.BUCKET.get(key);
  if (!object) throw new HttpError(500, "the stored diagram is missing");
  return object.text();
}

export async function findByName(env: Env, space: string, name: string): Promise<DiagramRow | undefined> {
  return (await env.DB.prepare("SELECT * FROM diagrams WHERE space = ? AND name = ?").bind(space, name).first<DiagramRow>()) ?? undefined;
}

async function spaceRows(env: Env, space: string): Promise<DiagramRow[]> {
  return (await env.DB.prepare("SELECT * FROM diagrams WHERE space = ? ORDER BY name").bind(space).all<DiagramRow>()).results;
}

export async function spaceFiles(env: Env, space: string): Promise<Record<string, string>> {
  const rows = await spaceRows(env, space);
  const texts = await Promise.all(rows.map((row) => readObject(env, sourceKey(row, row.version))));
  return Object.fromEntries(rows.map((row, index) => [row.name, texts[index]!]));
}

export async function listDiagrams(env: Env, user: User, space: string, withSources: boolean): Promise<{ diagrams: DiagramSummary[]; sources?: Record<string, string>; role: Role }> {
  const role = await requireRole(env, user, space, "read");
  const rows = await spaceRows(env, space);
  const diagrams = rows.map(summary);
  if (!withSources) return { diagrams, role };
  const texts = await Promise.all(rows.map((row) => readObject(env, sourceKey(row, row.version))));
  return { diagrams, sources: Object.fromEntries(rows.map((row, index) => [row.name, texts[index]!])), role };
}

export async function createDiagram(env: Env, user: User, space: string, name: string, source: string): Promise<DiagramSummary> {
  await requireRole(env, user, space, "write");
  const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM diagrams WHERE space = ?").bind(space).first<{ total: number }>();
  if ((count?.total ?? 0) >= MAX_DIAGRAMS_PER_SPACE) throw new HttpError(409, `a workspace can hold up to ${MAX_DIAGRAMS_PER_SPACE} diagrams`);
  if (await findByName(env, space, name)) throw new HttpError(409, `${name} already exists`);
  const row = { id: crypto.randomUUID(), user_id: user.id };
  const now = Date.now();
  const size = new TextEncoder().encode(source).length;
  const { kind, title } = diagramHeader(source);
  await env.BUCKET.put(sourceKey(row, 1), source, { httpMetadata: { contentType: "text/plain; charset=utf-8" } });
  await env.DB.batch([
    env.DB.prepare("INSERT INTO diagrams (id, user_id, space, name, kind, title, version, size, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)").bind(
      row.id,
      user.id,
      space,
      name,
      kind,
      title,
      size,
      now,
      now,
    ),
    env.DB.prepare("INSERT INTO diagram_versions (diagram_id, version, size, created_at) VALUES (?, 1, ?, ?)").bind(row.id, size, now),
  ]);
  await env.JOBS.send({ type: "render", diagramId: row.id, version: 1 });
  return summary(await byId(env, row.id));
}

export async function saveDiagram(env: Env, user: User, id: string, source: string, baseVersion: unknown, checkpoint = false): Promise<DiagramSummary> {
  const row = await access(env, user, id, "write");
  if (typeof baseVersion !== "number" || baseVersion !== row.version) throw new HttpError(409, "this diagram changed somewhere else; reload it before saving");
  const now = Date.now();
  const size = new TextEncoder().encode(source).length;
  const { kind, title } = diagramHeader(source);
  const coalesce = !checkpoint && now - row.updated_at < COALESCE_MS && row.version > 1;
  const version = coalesce ? row.version : row.version + 1;
  await env.BUCKET.put(sourceKey(row, version), source, { httpMetadata: { contentType: "text/plain; charset=utf-8" } });
  const statements = [
    env.DB.prepare("UPDATE diagrams SET kind = ?, title = ?, version = ?, size = ?, updated_at = ? WHERE id = ? AND version = ?").bind(kind, title, version, size, now, id, row.version),
    coalesce
      ? env.DB.prepare("UPDATE diagram_versions SET size = ?, created_at = ? WHERE diagram_id = ? AND version = ?").bind(size, now, id, version)
      : env.DB.prepare("INSERT INTO diagram_versions (diagram_id, version, size, created_at) VALUES (?, ?, ?, ?)").bind(id, version, size, now),
  ];
  const [update] = await env.DB.batch(statements);
  if (!update?.meta.changes) throw new HttpError(409, "this diagram changed somewhere else; reload it before saving");
  await env.JOBS.send({ type: "render", diagramId: id, version });
  if (!coalesce && version > KEEP_VERSIONS) await env.JOBS.send({ type: "prune", diagramId: id, userId: row.user_id });
  return summary(await byId(env, id));
}

export async function renameDiagram(env: Env, user: User, id: string, name: string): Promise<DiagramSummary & { updated: string[] }> {
  const row = await access(env, user, id, "write");
  if (row.name === name) return { ...summary(row), updated: [] };
  const taken = await findByName(env, row.space, name);
  if (taken && taken.id !== id) throw new HttpError(409, `${name} already exists`);
  const moved = moveFile(await spaceFiles(env, row.space), row.name, name);
  await env.DB.prepare("UPDATE diagrams SET name = ?, updated_at = ? WHERE id = ?").bind(name, Date.now(), id).run();
  for (const changed of moved.changed) {
    const target = await findByName(env, row.space, changed);
    if (target) await saveDiagram(env, user, target.id, moved.files[changed]!, target.version, true);
  }
  return { ...summary(await byId(env, id)), updated: moved.changed };
}

export async function purgeDiagram(env: Env, row: DiagramRow): Promise<void> {
  await env.DB.prepare("DELETE FROM diagrams WHERE id = ?").bind(row.id).run();
  await env.JOBS.sendBatch([{ body: { type: "purge", prefix: `users/${row.user_id}/diagrams/${row.id}/` } }, { body: { type: "purge", prefix: `renders/${row.id}/` } }]);
}

export async function deleteDiagram(env: Env, user: User, id: string): Promise<void> {
  await purgeDiagram(env, await access(env, user, id, "write"));
}

export async function purgeSpace(env: Env, space: string): Promise<void> {
  for (const row of await spaceRows(env, space)) await purgeDiagram(env, row);
}

export async function listVersions(env: Env, user: User, id: string): Promise<{ version: number; size: number; createdAt: number }[]> {
  await access(env, user, id, "read");
  const { results } = await env.DB.prepare("SELECT version, size, created_at FROM diagram_versions WHERE diagram_id = ? ORDER BY version DESC")
    .bind(id)
    .all<{ version: number; size: number; created_at: number }>();
  return results.map((row) => ({ version: row.version, size: row.size, createdAt: row.created_at }));
}

export async function readVersion(env: Env, user: User, id: string, version: number): Promise<string> {
  const row = await access(env, user, id, "read");
  const exists = await env.DB.prepare("SELECT version FROM diagram_versions WHERE diagram_id = ? AND version = ?").bind(id, version).first();
  if (!exists) throw new HttpError(404, "version not found");
  return readObject(env, sourceKey(row, version));
}

export async function readCurrent(env: Env, row: DiagramRow): Promise<string> {
  return readObject(env, sourceKey(row, row.version));
}

export async function thumbnail(env: Env, user: User, id: string): Promise<R2ObjectBody> {
  await access(env, user, id, "read");
  const object = await env.BUCKET.get(thumbKey(id));
  if (!object) throw new HttpError(404, "no thumbnail yet");
  return object;
}

export async function setShare(env: Env, user: User, id: string, on: boolean): Promise<string | null> {
  const row = await access(env, user, id, "write");
  const token = on ? (row.share_token ?? randomToken(18)) : null;
  await env.DB.prepare("UPDATE diagrams SET share_token = ? WHERE id = ?").bind(token, id).run();
  return token;
}

export async function sharedDiagram(env: Env, token: string): Promise<DiagramRow> {
  const row = await env.DB.prepare("SELECT * FROM diagrams WHERE share_token = ?").bind(token).first<DiagramRow>();
  if (!row) throw new HttpError(404, "this link doesn't exist or was turned off");
  return row;
}

export async function pruneVersions(env: Env, userId: string, diagramId: string): Promise<void> {
  const { results } = await env.DB.prepare("SELECT version FROM diagram_versions WHERE diagram_id = ? ORDER BY version DESC LIMIT -1 OFFSET ?")
    .bind(diagramId, KEEP_VERSIONS)
    .all<{ version: number }>();
  if (results.length === 0) return;
  const owner = { user_id: userId, id: diagramId };
  await env.BUCKET.delete(results.flatMap((row) => [sourceKey(owner, row.version), renderKey(diagramId, row.version)]));
  await env.DB.prepare(`DELETE FROM diagram_versions WHERE diagram_id = ? AND version IN (${results.map(() => "?").join(", ")})`)
    .bind(diagramId, ...results.map((row) => row.version))
    .run();
}
