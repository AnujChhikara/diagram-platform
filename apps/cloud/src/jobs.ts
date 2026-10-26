import { pruneVersions, renderKey, spaceFiles, thumbKey, type DiagramRow } from "./diagrams.ts";
import { drainDeliveryCleanup } from "./delivery-cleanup.ts";
import { lightSvgFor, svgFor, thumbnailFor } from "./engine.ts";
import { workspaceStamp } from "./render-cache.ts";
import { compile } from "@dg/core/portable";
import type { Env, Job } from "./env.ts";

const PURGE_PAGE = 500;

export async function renderStored(env: Env, row: DiagramRow, withThumbnail = false): Promise<string | undefined> {
  const stamp = await workspaceStamp(env,row.space);
  const files = await spaceFiles(env, row.space);
  const compiled = compile(files, row.name);
  if (!compiled.ok) return undefined;
  if (compiled.doc.nodes.length > 40) return undefined;
  const svg = await svgFor(files, row.name);
  if (svg === undefined) return undefined;
  let thumbnail: Uint8Array | undefined;
  if (withThumbnail) {
    const light = await lightSvgFor(files,row.name);
    if (light !== undefined) thumbnail = await thumbnailFor(light);
  }
  // A late render must not publish an old dependency snapshot as a current cache.
  if (stamp === await workspaceStamp(env,row.space)) {
    await env.BUCKET.put(renderKey(row.id, row.version), svg, { httpMetadata: { contentType: "image/svg+xml" }, customMetadata: {stamp} });
    if (thumbnail) await env.BUCKET.put(thumbKey(row.id), thumbnail, { httpMetadata: { contentType: "image/png" }, customMetadata: {stamp} });
  }
  return svg;
}

async function renderJob(env: Env, diagramId: string, version: number): Promise<void> {
  const row = await env.DB.prepare("SELECT * FROM diagrams WHERE id = ?").bind(diagramId).first<DiagramRow>();
  if (!row || row.version !== version) return;
  await renderStored(env, row, true);
}

async function purge(env: Env, prefix: string): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await env.BUCKET.list({ prefix, limit: PURGE_PAGE, ...(cursor ? { cursor } : {}) });
    if (page.objects.length > 0) await env.BUCKET.delete(page.objects.map((object) => object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

export async function runJob(env: Env, job: Job): Promise<void> {
  if (job.type === "render") return renderJob(env, job.diagramId, job.version);
  if (job.type === "purge") return purge(env, job.prefix);
  if (job.type === "delivery-cleanup" || job.type === "cleanup-deliveries") {
    await drainDeliveryCleanup(env, { limit: (job as { limit?: number }).limit });
    return;
  }
  return pruneVersions(env, job.userId, job.diagramId);
}
