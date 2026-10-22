import { pruneVersions, renderKey, spaceFiles, thumbKey, type DiagramRow } from "./diagrams.ts";
import { lightSvgFor, svgFor, thumbnailFor } from "./engine.ts";
import type { Env, Job } from "./env.ts";

const PURGE_PAGE = 500;

export async function renderStored(env: Env, row: DiagramRow): Promise<string | undefined> {
  const files = await spaceFiles(env, row.space);
  const svg = await svgFor(files, row.name);
  if (svg === undefined) return undefined;
  await env.BUCKET.put(renderKey(row.id, row.version), svg, { httpMetadata: { contentType: "image/svg+xml" } });
  const light = await lightSvgFor(files, row.name);
  if (light !== undefined) await env.BUCKET.put(thumbKey(row.id), await thumbnailFor(light), { httpMetadata: { contentType: "image/png" } });
  return svg;
}

async function renderJob(env: Env, diagramId: string, version: number): Promise<void> {
  const row = await env.DB.prepare("SELECT * FROM diagrams WHERE id = ?").bind(diagramId).first<DiagramRow>();
  if (!row || row.version !== version) return;
  await renderStored(env, row);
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
  return pruneVersions(env, job.userId, job.diagramId);
}
