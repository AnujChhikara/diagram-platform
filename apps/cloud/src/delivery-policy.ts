import type { Env, User } from "./env.ts";
import { allows, roleIn, type Role } from "./spaces.ts";
import { sourceKey } from "./diagrams.ts";
import { sha256 } from "./crypto.ts";
import { parseCapturedDependencyIdentity, type CapturedDependencyIdentity } from "./source-bundle.ts";
import { RENDERER_VERSION } from "@dg/core/portable";

export type DeliveryAccessInput = {
  creatorId: string;
  diagramId: string;
  space: string;
  snapshotRevision: string;
  capturedRendererVersion: string;
  manifest: CapturedDependencyIdentity | null;
  audience: "private" | "public";
  viewer?: User;
  parentShareHash?: string | null;
};

export type DeliveryAccessResult =
  | { allowed: true; state: "current" | "stale" }
  | { allowed: false; state: "unknown" | "permission-denied" };

type UserRow = { id: string; email: string; name: string | null; avatar_url: string | null };
type DiagramRow = {
  id: string;
  user_id: string;
  space: string;
  name: string;
  version: number;
  source_key: string | null;
  share_token: string | null;
};

function mapUser(row: UserRow): User {
  return { id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url };
}

function sourceRevision(row: DiagramRow): string {
  return row.source_key ?? sourceKey(row, row.version);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 4096;
}

function unknownResult(): DeliveryAccessResult {
  return { allowed: false, state: "unknown" };
}

function deniedResult(): DeliveryAccessResult {
  return { allowed: false, state: "permission-denied" };
}

export async function deliveryAccess(env: Env, input: DeliveryAccessInput): Promise<DeliveryAccessResult> {
  // Strict audience validation.
  if (input.audience !== "private" && input.audience !== "public") return unknownResult();

  // Basic required string validation.
  if (!isNonEmptyString(input.creatorId)) return unknownResult();
  if (!isNonEmptyString(input.diagramId)) return unknownResult();
  if (!isNonEmptyString(input.space)) return unknownResult();
  if (!isNonEmptyString(input.snapshotRevision)) return unknownResult();
  if (!isNonEmptyString(input.capturedRendererVersion)) return unknownResult();

  const context = { diagramId: input.diagramId, space: input.space, revision: input.snapshotRevision };

  // Strict manifest revalidation; no path fallback.
  let manifest: CapturedDependencyIdentity | null;
  try {
    manifest = parseCapturedDependencyIdentity(input.manifest, context);
  } catch {
    return unknownResult();
  }
  if (!manifest) return unknownResult();

  // Fetch creator user with actual field mapping.
  let creator: User | undefined;
  try {
    const row = await env.DB.prepare("SELECT id, email, name, avatar_url FROM users WHERE id = ?")
      .bind(input.creatorId)
      .first<UserRow>();
    creator = row ? mapUser(row) : undefined;
  } catch {
    return unknownResult();
  }
  if (!creator) return deniedResult();

  // Fetch at most 64 current diagrams by captured IDs in one query.
  const ids = manifest.entries.map((entry) => entry.diagramId);
  if (ids.length === 0 || ids.length > 64) return unknownResult();

  let rows: DiagramRow[];
  try {
    const placeholders = ids.map(() => "?").join(",");
    const result = await env.DB.prepare(`SELECT id, user_id, space, name, version, source_key, share_token FROM diagrams WHERE id IN (${placeholders})`)
      .bind(...ids)
      .all<DiagramRow>();
    rows = result.results;
  } catch {
    return unknownResult();
  }

  const byId = new Map(rows.map((row) => [row.id, row]));
  // Require all captured IDs exist.
  for (const id of ids) {
    if (!byId.has(id)) return unknownResult();
  }

  // Require current.space === captured originalSpace for every entry.
  for (const entry of manifest.entries) {
    const current = byId.get(entry.diagramId)!;
    if (current.space !== entry.originalSpace) return deniedResult();
  }

  // ACL: creator must currently have WRITE authority in original workspace.
  let creatorRole: Role | undefined;
  try {
    creatorRole = await roleIn(env, creator, input.space);
  } catch {
    return unknownResult();
  }
  if (!allows(creatorRole, "write")) return deniedResult();

  const originalSpace = input.space;

  if (input.audience === "private") {
    const viewer = input.viewer;
    if (!viewer || typeof viewer.id !== "string" || viewer.id.length === 0) return deniedResult();
    let viewerRole: Role | undefined;
    try {
      viewerRole = await roleIn(env, viewer, originalSpace);
    } catch {
      return unknownResult();
    }
    if (!allows(viewerRole, "read")) return deniedResult();
  } else {
    // Public: requires nonempty bound parentShareHash === sha256(current root share_token).
    const parentHash = input.parentShareHash;
    if (typeof parentHash !== "string" || parentHash.length === 0) return deniedResult();

    const rootEntry = manifest.entries.find((entry) => entry.path === manifest.entryPath);
    if (!rootEntry) return unknownResult();
    const rootRow = byId.get(rootEntry.diagramId);
    if (!rootRow) return unknownResult();
    if (!rootRow.share_token) return deniedResult();
    let computed: string;
    try {
      computed = await sha256(rootRow.share_token);
    } catch {
      return unknownResult();
    }
    if (computed !== parentHash) return deniedResult();
  }

  // Only after all positive authority, compare captured vs current.
  let stale = false;
  for (const entry of manifest.entries) {
    const current = byId.get(entry.diagramId)!;
    if (entry.path !== current.name) stale = true;
    if (entry.revision !== sourceRevision(current)) stale = true;
    if (entry.version !== current.version) stale = true;
    if (input.capturedRendererVersion !== RENDERER_VERSION) stale = true;
  }

  return stale ? { allowed: true, state: "stale" } : { allowed: true, state: "current" };
}
