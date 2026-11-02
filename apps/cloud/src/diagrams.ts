import { sha256 } from "./crypto.ts";
import { compile, moveFile } from "@dg/core/portable";
import type { Document, Edge, Node } from "@dg/model";
import { auditWrite, checkIdempotency, idempotencyStatements, recordIdempotency, type AuditOperation, type AuditResult } from "./audit.ts";
import { usageDay, writeError } from "./accounts.ts";
import { randomToken } from "./crypto.ts";
import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";
import { workspaceStamp } from "./render-cache.ts";
import { isAdmin } from "./auth.ts";
import { requireRole, roleIn, type Need, type Role } from "./spaces.ts";

export const MAX_SOURCE_BYTES = 256 * 1024;
export const MAX_DIAGRAMS_PER_SPACE = 500;
export const MAX_WORKSPACE_SOURCE_BYTES = 16 * 1024 * 1024;
export const KEEP_VERSIONS = 50;
const COALESCE_MS = 2 * 60 * 1000;
const NAME = /^(?:[A-Za-z0-9][\w.-]{0,40}\/){0,4}[A-Za-z0-9][\w.-]{0,78}\.dg$/;
const HEADER = /^\s*([a-z][a-z0-9]*)(?:\s+"([^"]*)")?/;

export type DiagramRow = {
  id: string;
  source_key: string | null;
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

export type DiagramSummary = { id: string; name: string; kind: string; title: string | null; version: number; revision: string; size: number; shared: boolean; updatedAt: number; space: string };

export function summary(row: DiagramRow): DiagramSummary {
  return { id: row.id, name: row.name, kind: row.kind, title: row.title, version: row.version, revision: sourceRevision(row), size: row.size, shared: row.share_token !== null, updatedAt: row.updated_at, space: row.space };
}

export class RevisionConflictError extends HttpError {
  readonly code = "REVISION_CONFLICT";
  constructor(
    readonly currentRevision: string,
    readonly currentVersion: number,
    readonly diff: SemanticDiff | undefined,
  ) {
    super(409, "this diagram changed somewhere else; reload it before saving");
  }
}

export type SemanticNodeChange = { id: string; type: string };
export type SemanticEdgeChange = { key: string; from: string; to: string };

export type SemanticDiff = {
  changedSections: string[];
  truncated: boolean;
  nodes: { added: SemanticNodeChange[]; removed: SemanticNodeChange[]; changed: SemanticNodeChange[] };
  edges: { added: SemanticEdgeChange[]; removed: SemanticEdgeChange[]; changed: SemanticEdgeChange[] };
};

const DIFF_LIMIT = 50;

function fingerprint(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(fingerprint).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>).filter(([key]) => key !== "comments").sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => `${JSON.stringify(key)}:${fingerprint(item)}`).join(",")}}`;
}
function nodeFingerprint(node: Node): string { return fingerprint(node); }

function edgeKey(edge: Edge): string {
  return edge.id;
}

function edgeFingerprint(edge: Edge): string {
  return fingerprint(edge);
}

export function documentDiff(before: Document, after: Document): SemanticDiff {
  const beforeNodes = new Map(before.nodes.map((node) => [node.id, node]));
  const afterNodes = new Map(after.nodes.map((node) => [node.id, node]));
  const nodes: SemanticDiff["nodes"] = { added: [], removed: [], changed: [] };
  for (const [id, node] of afterNodes) {
    if (!beforeNodes.has(id)) nodes.added.push({ id, type: node.type });
  }
  for (const [id, node] of beforeNodes) {
    if (!afterNodes.has(id)) nodes.removed.push({ id, type: node.type });
  }
  for (const [id, afterNode] of afterNodes) {
    const beforeNode = beforeNodes.get(id);
    if (beforeNode && nodeFingerprint(beforeNode) !== nodeFingerprint(afterNode)) {
      nodes.changed.push({ id, type: afterNode.type });
    }
  }

  const beforeEdges = new Map(before.edges.map((edge) => [edgeKey(edge), edge]));
  const afterEdges = new Map(after.edges.map((edge) => [edgeKey(edge), edge]));
  const edges: SemanticDiff["edges"] = { added: [], removed: [], changed: [] };
  for (const [key, edge] of afterEdges) {
    if (!beforeEdges.has(key)) edges.added.push({ key, from: edge.from, to: edge.to });
  }
  for (const [key, edge] of beforeEdges) {
    if (!afterEdges.has(key)) edges.removed.push({ key, from: edge.from, to: edge.to });
  }
  for (const [key, afterEdge] of afterEdges) {
    const beforeEdge = beforeEdges.get(key);
    if (beforeEdge && edgeFingerprint(beforeEdge) !== edgeFingerprint(afterEdge)) {
      edges.changed.push({ key, from: afterEdge.from, to: afterEdge.to });
    }
  }

  return {
    changedSections: (["kind", "title", "uses", "steps", "view", "colors", "layout", "chart", "meta"] as const).filter((key) => fingerprint(before[key]) !== fingerprint(after[key])),
    truncated: [...Object.values(nodes), ...Object.values(edges)].some((changes) => changes.length > DIFF_LIMIT),
    nodes: { added: nodes.added.slice(0, DIFF_LIMIT), removed: nodes.removed.slice(0, DIFF_LIMIT), changed: nodes.changed.slice(0, DIFF_LIMIT) },
    edges: { added: edges.added.slice(0, DIFF_LIMIT), removed: edges.removed.slice(0, DIFF_LIMIT), changed: edges.changed.slice(0, DIFF_LIMIT) },
  };
}

async function compileDiff(env: Env, space: string, name: string, before: string, after: string): Promise<SemanticDiff | undefined> {
  const files = await spaceFiles(env, space);
  const beforeCompiled = compile({ ...files, [name]: before }, name);
  const afterCompiled = compile({ ...files, [name]: after }, name);
  if (!beforeCompiled.ok || !afterCompiled.ok) return undefined;
  return documentDiff(beforeCompiled.doc, afterCompiled.doc);
}

export async function semanticDiff(env: Env, space: string, name: string, before: string, after: string): Promise<SemanticDiff | undefined> {
  return compileDiff(env, space, name, before, after);
}

export function sourceKey(row: Pick<DiagramRow, "user_id" | "id">, version: number): string {
  return `users/${row.user_id}/diagrams/${row.id}/v${version}.dg`;
}

export function sourceRevision(row: DiagramRow): string {
  return row.source_key ?? sourceKey(row, row.version);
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
  const texts = await Promise.all(rows.map((row) => readCurrent(env, row)));
  return Object.fromEntries(rows.map((row, index) => [row.name, texts[index]!]));
}

export async function listDiagrams(env: Env, user: User, space: string, withSources: boolean): Promise<{ diagrams: DiagramSummary[]; sources?: Record<string, string>; role: Role }> {
  const role = await requireRole(env, user, space, "read");
  const rows = await spaceRows(env, space);
  const diagrams = rows.map(summary);
  if (!withSources) return { diagrams, role };
  const texts = await Promise.all(rows.map((row) => readCurrent(env, row)));
  return { diagrams, sources: Object.fromEntries(rows.map((row, index) => [row.name, texts[index]!])), role };
}

export async function createDiagram(env: Env, user: User, space: string, name: string, source: string, idempotencyKey?: unknown): Promise<DiagramSummary> {
  return (await createDiagrams(env, user, space, [[name, source]], idempotencyKey))[0]!;
}

/** A transport error can hide a committed D1 batch. Never delete a referenced source. */
async function discardCandidates(env: Env, keys: string[]): Promise<void> {
  try {
    for (let offset = 0; offset < keys.length; offset += 40) {
      const chunk = keys.slice(offset, offset + 40);
      const placeholders = chunk.map(() => "?").join(",");
      const referenced = await env.DB.prepare(`SELECT source_key FROM diagrams WHERE source_key IN (${placeholders})
        UNION SELECT source_key FROM diagram_versions WHERE source_key IN (${placeholders})`)
        .bind(...chunk, ...chunk).all<{ source_key: string }>();
      const live = new Set(referenced.results.map(row => row.source_key));
      const garbage = chunk.filter(key => !live.has(key));
      if (garbage.length) await env.BUCKET.delete(garbage);
    }
  } catch (error) {
    // Leave an orphan rather than risk deleting a committed source if D1 is unavailable.
    console.error("candidate cleanup failed", error);
  }
}

/** One database transaction for the complete dependency graph of a copy/import. */
export async function createDiagrams(env: Env, user: User, space: string, files: [string, string][], idempotencyKey?: unknown): Promise<DiagramSummary[]> {
  await requireRole(env, user, space, "write");
  if (!files.length) return [];
  if (files.length > MAX_DIAGRAMS_PER_SPACE) throw new HttpError(409, `a workspace can hold up to ${MAX_DIAGRAMS_PER_SPACE} diagrams`);
  const requestHash = await sha256(JSON.stringify([space, files]));
  const cached = await checkIdempotency(env, user.id, idempotencyKey, "create", requestHash);
  if (cached) return cached as DiagramSummary[];
  const now = Date.now();
  const rows = files.map(([name, source]) => {
    readName(name); readSource(source);
    const id = crypto.randomUUID();
    return { id, source, name, key: `users/${user.id}/diagrams/${id}/v1-${crypto.randomUUID()}.dg`, size: new TextEncoder().encode(source).length, ...diagramHeader(source) };
  });
  const summaries = rows.map(row => summary({ ...row, user_id: user.id, space, version: 1, source_key: row.key, share_token: null, created_at: now, updated_at: now }));
  try {
    // Write immutable candidates first: storage failures never reach accounting.
    for (const row of rows) await env.BUCKET.put(row.key, row.source, { httpMetadata: { contentType: "text/plain; charset=utf-8" } });
    const { day } = usageDay();
    const writeActor = await isAdmin(env, user) ? null : user.id;
    await env.DB.batch([...rows.flatMap(row => [
      env.DB.prepare("INSERT INTO diagrams (id,user_id,space,name,kind,title,version,size,created_at,updated_at,source_key,write_actor,write_day) VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?)")
        .bind(row.id,user.id,space,row.name,row.kind,row.title,row.size,now,now,row.key,writeActor,day),
      env.DB.prepare("INSERT INTO diagram_versions (diagram_id,version,size,created_at,source_key) VALUES (?,1,?,?,?)").bind(row.id,row.size,now,row.key),
    ]), ...idempotencyStatements(env,user.id,idempotencyKey,"create",summaries.map((item) => item.id).join(","),summaries,requestHash)]);
  } catch (error) {
    await discardCandidates(env, rows.map(row => row.key));
    const replay = await checkIdempotency(env,user.id,idempotencyKey,"create",requestHash);
    if (replay !== undefined) return replay as DiagramSummary[];
    writeError(error);
  }
  // A queue outage must not tell the client a committed save failed and invite a retry.
  for (const row of rows) await env.JOBS.send({ type: "render", diagramId: row.id, version: 1 }).catch(error => console.error("render enqueue failed", error));
  for (const row of rows) {
    await auditWrite(env, { actor: user.id, operation: "create", resource: row.id, space, revisionBefore: null, revisionAfter: row.key, result: "success", idempotencyKey });
  }
  return summaries;
}

async function revisionConflict(env: Env, user: User, row: DiagramRow, source: string): Promise<RevisionConflictError> {
  const current = await access(env,user,row.id,"write");
  let diff: SemanticDiff | undefined;
  try { diff = await compileDiff(env, current.space, current.name, await readCurrent(env, current), source); } catch { /* A concurrent coalesced save may retire this source; return the safe conflict without a diff. */ }
  return new RevisionConflictError(sourceRevision(current), current.version, diff);
}

export async function saveDiagram(env: Env, user: User, id: string, source: string, baseVersion: unknown, checkpoint = false, expectedRevision?: unknown, idempotencyKey?: unknown, operation: AuditOperation = "update"): Promise<DiagramSummary> {
  const row = await access(env, user, id, "write");
  const requestHash = await sha256(JSON.stringify([id, source, checkpoint, expectedRevision]));
  const cached = await checkIdempotency(env, user.id, idempotencyKey, operation, requestHash);
  if (cached) return cached as DiagramSummary;
  const hasVersion = typeof baseVersion === "number";
  const hasRevision = expectedRevision !== undefined;
  if (hasVersion && baseVersion !== row.version) throw await revisionConflict(env, user, row, source);
  if (row.source_key !== null && !hasRevision) throw new HttpError(409, "reload this diagram and include its latest revision before saving");
  if (hasRevision && expectedRevision !== sourceRevision(row)) throw await revisionConflict(env, user, row, source);
  readSource(source);
  if (await readCurrent(env, row) === source) {
    await auditWrite(env, { actor: user.id, operation, resource: id, space: row.space, revisionBefore: sourceRevision(row), revisionAfter: sourceRevision(row), result: "unchanged", idempotencyKey });
    await recordIdempotency(env, user.id, idempotencyKey, operation, id, summary(row), requestHash);
    return summary(row);
  }
  const beforeRevision = sourceRevision(row);
  const now = Date.now();
  const size = new TextEncoder().encode(source).length;
  const { kind, title } = diagramHeader(source);
  const coalesce = hasRevision && !checkpoint && now - row.updated_at < COALESCE_MS && row.version > 1;
  const version = coalesce ? row.version : row.version + 1;
  const key = `users/${row.user_id}/diagrams/${id}/v${version}-${crypto.randomUUID()}.dg`;
  const result = summary({ ...row, kind, title, version, size, updated_at: now, source_key: key });
  try {
    await env.BUCKET.put(key, source, { httpMetadata: { contentType: "text/plain; charset=utf-8" } });
    const [update] = await env.DB.batch([
      env.DB.prepare("UPDATE diagrams SET kind=?,title=?,version=?,size=?,updated_at=?,source_key=?,write_actor=?,write_day=? WHERE id=? AND version=? AND source_key IS ?")
        .bind(kind,title,version,size,now,key,await isAdmin(env, user) ? null : user.id,usageDay().day,id,row.version,row.source_key ?? null),
      // A losing CAS never changes history, including coalesced history.
      env.DB.prepare(`INSERT INTO diagram_versions (diagram_id,version,size,created_at,source_key)
        SELECT id,version,size,updated_at,source_key FROM diagrams WHERE id=? AND source_key=?
        ON CONFLICT(diagram_id,version) DO UPDATE SET size=excluded.size,created_at=excluded.created_at,source_key=excluded.source_key`).bind(id,key),
      ...idempotencyStatements(env,user.id,idempotencyKey,operation,id,result,requestHash,{id,key}),
    ]);
    if (!update?.meta.changes) {
      const replay = await checkIdempotency(env,user.id,idempotencyKey,operation,requestHash);
      if (replay !== undefined) { await discardCandidates(env,[key]); return replay as DiagramSummary; }
      throw await revisionConflict(env, user, row, source);
    }
  } catch (error) {
    await discardCandidates(env, [key]);
    const replay = await checkIdempotency(env,user.id,idempotencyKey,operation,requestHash);
    if (replay !== undefined) return replay as DiagramSummary;
    writeError(error);
  }
  if (coalesce) await env.BUCKET.delete(row.source_key ?? sourceKey(row, row.version)).catch(() => {});
  await env.JOBS.send({ type: "render", diagramId: id, version }).catch(error => console.error("render enqueue failed", error));
  if (!coalesce && version > KEEP_VERSIONS) await env.JOBS.send({ type: "prune", diagramId: id, userId: row.user_id }).catch(error => console.error("prune enqueue failed", error));
  await auditWrite(env, { actor: user.id, operation, resource: id, space: row.space, revisionBefore: beforeRevision, revisionAfter: key, result: "success", idempotencyKey });
  return result;
}

export async function renameDiagram(env: Env, user: User, id: string, name: string): Promise<DiagramSummary & { updated: string[] }> {
  const original = await access(env, user, id, "write");
  readName(name);
  const rows = await spaceRows(env, original.space);
  const row = rows.find(candidate => candidate.id === id);
  if (!row) throw new HttpError(404, "diagram not found");
  if (row.name === name) return { ...summary(row), updated: [] };
  if (rows.some(candidate => candidate.name === name)) throw new HttpError(409, `${name} already exists`);
  const texts = await Promise.all(rows.map(candidate => readCurrent(env, candidate)));
  const files = Object.fromEntries(rows.map((candidate, index) => [candidate.name, texts[index]!]));
  const moved = moveFile(files, row.name, name);
  const now = Date.now();
  const edits = moved.changed.map(changed => {
    const target = changed === name ? row : rows.find(candidate => candidate.name === changed)!;
    const source = moved.files[changed]!;
    readSource(source);
    return { row: target, source, key: `users/${target.user_id}/diagrams/${target.id}/v${target.version + 1}-${crypto.randomUUID()}.dg`, size: new TextEncoder().encode(source).length, ...diagramHeader(source) };
  });
  const guard = crypto.randomUUID();
  const snapshot = JSON.stringify(rows.map(candidate => ({ id: candidate.id, name: candidate.name, version: candidate.version, key: candidate.source_key })));
  const writeActor = await isAdmin(env, user) ? null : user.id;
  try {
    for (const edit of edits) await env.BUCKET.put(edit.key, edit.source, { httpMetadata: { contentType: "text/plain; charset=utf-8" } });
    const { day } = usageDay();
    await env.DB.batch([
      // Assert the whole planning snapshot inside the same transaction as every change.
      // A newly added dependency, concurrent rename or source update invalidates the plan.
      env.DB.prepare(`INSERT INTO diagram_write_guards(id, valid) VALUES (?, CASE WHEN
        (SELECT COUNT(*) FROM diagrams WHERE space=?)=? AND NOT EXISTS (
          SELECT 1 FROM json_each(?) expected LEFT JOIN diagrams d ON d.id=json_extract(expected.value, '$.id')
          WHERE d.id IS NULL OR d.space<>? OR d.name<>json_extract(expected.value, '$.name')
            OR d.version<>json_extract(expected.value, '$.version') OR d.source_key IS NOT json_extract(expected.value, '$.key')
        ) THEN 1 ELSE 0 END)`).bind(guard,row.space,rows.length,snapshot,row.space),
      env.DB.prepare("UPDATE diagrams SET name=?,updated_at=? WHERE id=?").bind(name,now,id),
      ...edits.flatMap(edit => [
        env.DB.prepare("UPDATE diagrams SET kind=?,title=?,version=?,size=?,updated_at=?,source_key=?,write_actor=?,write_day=? WHERE id=?")
          .bind(edit.kind,edit.title,edit.row.version+1,edit.size,now,edit.key,writeActor,day,edit.row.id),
        env.DB.prepare("INSERT INTO diagram_versions(diagram_id,version,size,created_at,source_key) VALUES (?,?,?,?,?)")
          .bind(edit.row.id,edit.row.version+1,edit.size,now,edit.key),
      ]),
      env.DB.prepare("DELETE FROM diagram_write_guards WHERE id=?").bind(guard),
    ]);
  } catch (error) {
    await discardCandidates(env, edits.map(edit => edit.key));
    writeError(error);
  }
  for (const changed of new Set([id,...edits.map(edit => edit.row.id)])) {
    const version = changed === id ? row.version + (edits.some(edit => edit.row.id === id) ? 1 : 0) : edits.find(edit => edit.row.id === changed)!.row.version + 1;
    await env.JOBS.send({ type: "render", diagramId: changed, version }).catch(error => console.error("render enqueue failed", error));
    if (version > KEEP_VERSIONS) await env.JOBS.send({ type: "prune", diagramId: changed, userId: rows.find(candidate => candidate.id === changed)!.user_id }).catch(error => console.error("prune enqueue failed", error));
  }
  const edited = edits.find(edit => edit.row.id === id);
  const result = { ...summary({ ...row, name, updated_at: now, ...(edited ? { kind: edited.kind, title: edited.title, version: row.version + 1, size: edited.size, source_key: edited.key } : {}) }), updated: moved.changed };
  await auditWrite(env, { actor: user.id, operation: "rename", resource: id, space: row.space, revisionBefore: sourceRevision(row), revisionAfter: edited?.key ?? sourceRevision(row), result: "success" });
  for (const changed of moved.changed) {
    if (changed === name) continue;
    const edit = edits.find((e) => e.row.name === changed);
    if (edit) await auditWrite(env, { actor: user.id, operation: "update", resource: edit.row.id, space: row.space, revisionBefore: sourceRevision(edit.row), revisionAfter: edit.key, result: "success" });
  }
  return result;
}

export async function purgeDiagram(env: Env, row: DiagramRow): Promise<void> {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("UPDATE managed_deliveries SET lifecycle = 'revoked', updated_at = ? WHERE diagram_id = ?").bind(now, row.id),
    env.DB.prepare("DELETE FROM diagrams WHERE id = ?").bind(row.id),
  ]);
  await env.JOBS.sendBatch([{ body: { type: "purge", prefix: `users/${row.user_id}/diagrams/${row.id}/` } }, { body: { type: "purge", prefix: `renders/${row.id}/` } }]);
}

export async function deleteDiagram(env: Env, user: User, id: string): Promise<void> {
  const row = await access(env, user, id, "write");
  const beforeRevision = sourceRevision(row);
  await purgeDiagram(env, row);
  await auditWrite(env, { actor: user.id, operation: "delete", resource: id, space: row.space, revisionBefore: beforeRevision, revisionAfter: null, result: "success" });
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
  const exists = await env.DB.prepare("SELECT source_key FROM diagram_versions WHERE diagram_id = ? AND version = ?").bind(id, version).first<{ source_key: string | null }>();
  if (!exists) throw new HttpError(404, "version not found");
  return readObject(env, exists.source_key ?? sourceKey(row, version));
}

export async function readCurrent(env: Env, row: DiagramRow): Promise<string> {
  return readObject(env, row.source_key ?? sourceKey(row, row.version));
}

/** The stored object without reading its body, so callers can check size metadata before text(). */
export async function currentObject(env: Env, row: DiagramRow): Promise<R2ObjectBody> {
  const object = await env.BUCKET.get(row.source_key ?? sourceKey(row, row.version));
  if (!object) throw new HttpError(500, "the stored diagram is missing");
  return object;
}

export async function thumbnail(env: Env, user: User, id: string): Promise<R2ObjectBody> {
  const row = await access(env, user, id, "read");
  const object = await env.BUCKET.get(thumbKey(id));
  if (!object || object.customMetadata?.stamp !== await workspaceStamp(env, row.space)) throw new HttpError(404, "no thumbnail yet");
  return object;
}

export async function setShare(env: Env, user: User, id: string, on: boolean): Promise<string | null> {
  const row = await access(env, user, id, "write");
  const token = on ? (row.share_token ?? randomToken(18)) : null;
  await env.DB.prepare("UPDATE diagrams SET share_token = ? WHERE id = ?").bind(token, id).run();
  await auditWrite(env, { actor: user.id, operation: "share", resource: id, space: row.space, revisionBefore: sourceRevision(row), revisionAfter: sourceRevision(row), result: "success", meta: { shared: on } });
  return token;
}

export async function sharedDiagram(env: Env, token: string): Promise<DiagramRow> {
  const row = await env.DB.prepare("SELECT * FROM diagrams WHERE share_token = ?").bind(token).first<DiagramRow>();
  if (!row) throw new HttpError(404, "this link doesn't exist or was turned off");
  return row;
}

export async function pruneVersions(env: Env, userId: string, diagramId: string): Promise<void> {
  const { results } = await env.DB.prepare("SELECT version, source_key FROM diagram_versions WHERE diagram_id = ? ORDER BY version DESC LIMIT -1 OFFSET ?")
    .bind(diagramId, KEEP_VERSIONS)
    .all<{ version: number; source_key: string | null }>();
  if (results.length === 0) return;
  const owner = { user_id: userId, id: diagramId };
  await env.BUCKET.delete(results.flatMap((row) => [row.source_key ?? sourceKey(owner, row.version), renderKey(diagramId, row.version)]));
  await env.DB.prepare(`DELETE FROM diagram_versions WHERE diagram_id = ? AND version IN (${results.map(() => "?").join(", ")})`)
    .bind(diagramId, ...results.map((row) => row.version))
    .run();
}
