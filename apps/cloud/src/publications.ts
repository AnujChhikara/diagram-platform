import { sha256 } from "./crypto.ts";
import { access } from "./diagrams.ts";
import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";
import type { Need } from "./spaces.ts";

export const DESTINATION_TYPES = ["website", "github", "google-docs", "confluence", "notion"] as const;
export const REVISION_POLICIES = ["latest", "pinned"] as const;
export const MAX_PUBLICATION_DRAFTS_PER_DIAGRAM = 20;
const MAX_LABEL_CHARACTERS = 100;
const MAX_REQUEST_KEY_CHARACTERS = 128;
const SNAPSHOT_ID = /^[\w-]{43}$/;
const INPUT_FIELDS = ["destinationType", "label", "revisionPolicy", "snapshotId", "idempotencyKey"];
const COLUMNS = "id, diagram_id, space, destination_type, label, revision_policy, snapshot_id, snapshot_available, actor, request_hash, created_at, updated_at";

export type DestinationType = (typeof DESTINATION_TYPES)[number];
export type RevisionPolicy = (typeof REVISION_POLICIES)[number];

/** Draft metadata only: `published` is always false and no host, URL or credential is represented. */
export type PublicationDraft = {
  id: string;
  diagramId: string;
  space: string;
  destinationType: DestinationType;
  label: string;
  revisionPolicy: RevisionPolicy;
  snapshotId: string | null;
  status: "draft" | "unavailable";
  published: false;
  actor: string;
  createdAt: number;
  updatedAt: number;
};

type DraftRow = {
  id: string;
  diagram_id: string;
  space: string;
  destination_type: DestinationType;
  label: string;
  revision_policy: RevisionPolicy;
  snapshot_id: string | null;
  snapshot_available: number;
  actor: string;
  request_hash?: string | null;
  created_at: number;
  updated_at: number;
};

type DraftInput = {
  destinationType: DestinationType;
  label: string;
  revisionPolicy: RevisionPolicy;
  snapshotId: string | null;
  idempotencyKey: string | undefined;
};

function toDraft(row: DraftRow): PublicationDraft {
  return {
    id: row.id,
    diagramId: row.diagram_id,
    space: row.space,
    destinationType: row.destination_type,
    label: row.label,
    revisionPolicy: row.revision_policy,
    snapshotId: row.snapshot_id,
    status: row.snapshot_available === 0 ? "unavailable" : "draft",
    published: false,
    actor: row.actor,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function readPublicationLabel(value: unknown): string {
  if (typeof value !== "string") throw new HttpError(400, "label must be text");
  const label = value.trim();
  if (label === "" || [...label].length > MAX_LABEL_CHARACTERS || /[\u0000-\u001f\u007f<>]/.test(label)) {
    throw new HttpError(400, "label must be 1 to 100 characters of plain text without control characters or angle brackets");
  }
  return label;
}

function readRequestKey(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length < 1 || value.length > MAX_REQUEST_KEY_CHARACTERS) throw new HttpError(400, "idempotencyKey must be 1 to 128 characters");
  return value;
}

function readDraftInput(value: unknown): DraftInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "publication draft must be an object");
  if (Object.keys(value).some((key) => !INPUT_FIELDS.includes(key))) throw new HttpError(400, "publication draft has an unknown field");
  const input = value as Record<string, unknown>;
  const destinationType = DESTINATION_TYPES.find((type) => type === input.destinationType);
  if (!destinationType) throw new HttpError(400, `destinationType must be one of ${DESTINATION_TYPES.join(", ")}`);
  const revisionPolicy = REVISION_POLICIES.find((policy) => policy === input.revisionPolicy);
  if (!revisionPolicy) throw new HttpError(400, "revisionPolicy must be latest or pinned");
  const snapshotId = input.snapshotId ?? null;
  if (snapshotId !== null && (typeof snapshotId !== "string" || !SNAPSHOT_ID.test(snapshotId))) throw new HttpError(400, "snapshotId must be a frozen capture id");
  if (revisionPolicy === "pinned" && snapshotId === null) throw new HttpError(400, "a pinned publication draft needs a snapshotId");
  if (revisionPolicy === "latest" && snapshotId !== null) throw new HttpError(400, "a latest publication draft cannot pin a snapshotId");
  return {
    destinationType,
    label: readPublicationLabel(input.label),
    revisionPolicy,
    snapshotId,
    idempotencyKey: readRequestKey(input.idempotencyKey),
  };
}

async function findByRequestKey(env: Env, keyHash: string): Promise<DraftRow | undefined> {
  return (await env.DB.prepare(`SELECT ${COLUMNS} FROM publication_drafts WHERE request_key_hash = ?`).bind(keyHash).first<DraftRow>()) ?? undefined;
}

function replay(row: DraftRow, requestHash: string): PublicationDraft {
  if (row.request_hash !== requestHash) throw new HttpError(409, "This idempotency key was already used for a different request. Use a new key.");
  return toDraft(row);
}

export async function createPublicationDraft(env: Env, user: User, diagramId: string, value: unknown): Promise<PublicationDraft> {
  const row = await access(env, user, diagramId, "write");
  const input = readDraftInput(value);
  const requestHash = await sha256(JSON.stringify([row.id, input.destinationType, input.label, input.revisionPolicy, input.snapshotId]));
  const keyHash = input.idempotencyKey === undefined ? null : await sha256(JSON.stringify([user.id, input.idempotencyKey]));
  if (keyHash) {
    const existing = await findByRequestKey(env, keyHash);
    if (existing) return replay(existing, requestHash);
  }
  if (input.snapshotId !== null) {
    const snapshot = await env.DB.prepare("SELECT storage_key FROM render_snapshots WHERE id = ? AND diagram_id = ?").bind(input.snapshotId, row.id).first<{ storage_key: string }>();
    if (!snapshot || !(await env.BUCKET.head(snapshot.storage_key))) throw new HttpError(404, "Frozen capture not found.");
  }
  const now = Date.now();
  const draft: DraftRow = { id: crypto.randomUUID(), diagram_id: row.id, space: row.space, destination_type: input.destinationType, label: input.label, revision_policy: input.revisionPolicy, snapshot_id: input.snapshotId, snapshot_available: 1, actor: user.id, created_at: now, updated_at: now };
  try {
    await env.DB.prepare("INSERT INTO publication_drafts (id, diagram_id, space, destination_type, label, revision_policy, snapshot_id, snapshot_available, actor, request_key_hash, request_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(draft.id, draft.diagram_id, draft.space, draft.destination_type, draft.label, draft.revision_policy, draft.snapshot_id, draft.snapshot_available, draft.actor, keyHash, keyHash === null ? null : requestHash, now, now)
      .run();
  } catch (error) {
    // A concurrent attempt with the same key may have won; its receipt decides whether this retry is a replay or a conflict.
    if (keyHash) {
      const existing = await findByRequestKey(env, keyHash);
      if (existing) return replay(existing, requestHash);
    }
    const message = String(error);
    if (message.includes("publication:draft-limit")) throw new HttpError(409, `a diagram can have up to ${MAX_PUBLICATION_DRAFTS_PER_DIAGRAM} publication drafts; remove one first`);
    if (message.includes("publication:snapshot-mismatch")) throw new HttpError(404, "Frozen capture not found.");
    throw error;
  }
  return toDraft({ ...draft, request_hash: requestHash });
}

export async function listPublicationDrafts(env: Env, user: User, diagramId: string): Promise<PublicationDraft[]> {
  const row = await access(env, user, diagramId, "read");
  const { results } = await env.DB.prepare(`SELECT ${COLUMNS} FROM publication_drafts WHERE diagram_id = ? ORDER BY created_at, id`).bind(row.id).all<DraftRow>();
  return results.map(toDraft);
}

async function draftFor(env: Env, user: User, id: string, need: Need): Promise<DraftRow> {
  const row = await env.DB.prepare(`SELECT ${COLUMNS} FROM publication_drafts WHERE id = ?`).bind(id).first<DraftRow>();
  if (!row) throw new HttpError(404, "publication draft not found");
  await access(env, user, row.diagram_id, need);
  return row;
}

export async function readPublicationDraft(env: Env, user: User, id: string): Promise<PublicationDraft> {
  return toDraft(await draftFor(env, user, id, "read"));
}

export async function deletePublicationDraft(env: Env, user: User, id: string): Promise<void> {
  const row = await draftFor(env, user, id, "write");
  const result = await env.DB.prepare("DELETE FROM publication_drafts WHERE id = ? AND diagram_id = ?").bind(id, row.diagram_id).run();
  if (!result.meta.changes) throw new HttpError(404, "publication draft not found");
}
