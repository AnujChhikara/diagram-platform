import { access, sourceRevision, type DiagramRow } from "./diagrams.ts";
import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";
import { sha256 } from "./crypto.ts";
import { workspaceStamp } from "./render-cache.ts";
import { parseClientScene } from "./client-scene.ts";
import type { Scene } from "@dg/layout";
import { RENDERER_VERSION } from "@dg/core/portable";

const MAX_SCENE_BYTES = 1024 * 1024;

/** Stamps are unpadded base64url SHA-256 digests: exactly 43 URL-safe characters. */
const STAMP_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function clientSceneKey(diagramId: string, workspaceStamp: string): string {
  if (!STAMP_PATTERN.test(workspaceStamp)) {
    throw new HttpError(400, "invalid workspace stamp");
  }
  return `renders/${diagramId}/client-scenes/${workspaceStamp}.json`;
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

export async function storeClientScene(
  env: Env,
  user: User,
  diagramId: string,
  expectedRevision: unknown,
  sceneInput: unknown,
): Promise<void> {
  const row = await access(env, user, diagramId, "write");
  const currentRevision = sourceRevision(row);
  if (expectedRevision === undefined || expectedRevision === null || expectedRevision !== currentRevision) {
    throw new HttpError(409, "this diagram changed somewhere else; reload it before saving");
  }

  const stamp = await workspaceStamp(env, row.space);
  const scene = parseClientScene(sceneInput);
  const serialized = JSON.stringify(scene);
  if (byteLength(serialized) > MAX_SCENE_BYTES) {
    throw new HttpError(413, "scene exceeds 1 MiB");
  }
  const digest = await sha256(serialized);

  const key = clientSceneKey(diagramId, stamp);
  const metadata: Record<string, string> = {
    workspaceStamp: stamp,
    sourceRevision: currentRevision,
    rendererVersion: RENDERER_VERSION,
    sha256: digest,
  };

  await env.BUCKET.put(key, serialized, {
    httpMetadata: { contentType: "application/json" },
    customMetadata: metadata,
  });

  let conflict = false;
  try {
    const current = await access(env, user, diagramId, "write");
    const currentStamp = await workspaceStamp(env, current.space);
    if (sourceRevision(current) !== currentRevision || currentStamp !== stamp) {
      conflict = true;
    }
  } catch {
    conflict = true;
  }

  if (conflict) {
    // The stale object stays under its old stamp key for later bounded cleanup.
    throw new HttpError(409, "this diagram changed somewhere else; reload it before saving");
  }

  // Bounded cleanup of stale client-scene objects for this diagram. This runs only
  // after a successful recheck; a later conflict skips deletion entirely.
  const prefix = `renders/${diagramId}/client-scenes/`;
  try {
    const listed = await env.BUCKET.list({ prefix, limit: 20 });
    const current = await access(env, user, diagramId, "write");
    const currentStamp = await workspaceStamp(env, current.space);
    if (sourceRevision(current) === currentRevision && currentStamp === stamp) {
      const currentKey = key;
      const staleKeys = (listed.objects ?? [])
        .map((object) => object.key)
        .filter((candidate): candidate is string =>
          typeof candidate === "string" && candidate.startsWith(prefix) && candidate !== currentKey,
        )
        .slice(0, 19);
      if (staleKeys.length > 0) {
        await env.BUCKET.delete(staleKeys);
      }
    }
  } catch {
    // Cleanup failures must never fail a committed upload.
    console.error("client scene cleanup failed");
  }
}

export async function readClientScene(
  env: Env,
  row: DiagramRow,
  expectedWorkspaceStamp: string,
): Promise<Scene | undefined> {
  const key = clientSceneKey(row.id, expectedWorkspaceStamp);
  const object = await env.BUCKET.get(key);
  if (!object) return undefined;

  const metadata = object.customMetadata as Record<string, string> | undefined;
  if (metadata?.workspaceStamp !== expectedWorkspaceStamp) return undefined;
  if (metadata?.sourceRevision !== sourceRevision(row)) return undefined;
  if (metadata?.rendererVersion !== RENDERER_VERSION) return undefined;

  let body: string;
  try {
    body = await object.text();
  } catch {
    return undefined;
  }

  const digest = await sha256(body);
  if (metadata?.sha256 !== digest) return undefined;

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(body);
  } catch {
    return undefined;
  }

  try {
    return parseClientScene(parsedJson);
  } catch {
    return undefined;
  }
}