import { requireV1Publishing } from "./features.ts";
import { dependencyBundle, dependencyFiles, parseCapturedDependencyIdentity, CAPTURED_DEPENDENCY_IDENTITY_VERSION, type CapturedDependencyIdentity, type DependencyBundle } from "./source-bundle.ts";
export { dependencyFiles, dependencyBundle } from "./source-bundle.ts";
export * from "./source-bundle.ts";
import { compile, dependencyDigest, paletteOf, renderIdentityHash, RENDERER_VERSION, sourcePayload, toSvg } from '@dg/core/portable';
import { access, sharedDiagram, sourceRevision, type DiagramRow } from './diagrams.ts';
import type { Env, User } from './env.ts';
import { HttpError } from './http.ts';
import { sha256 } from './crypto.ts';
import { themeSvgFor } from './engine.ts';
import { readClientScene, clientSceneKey } from './client-render.ts';
import { workspaceStamp } from './render-cache.ts';

export type RenderTheme = 'light' | 'dark' | 'auto';
type SnapshotRow = { id: string; diagram_id: string; revision: string; theme: RenderTheme; share_hash: string | null; storage_key: string; created_at: number; dependency_manifest: string | null; space: string };
export type Snapshot = { id: string; entry: string; files: Record<string,string>; svg: string; theme: RenderTheme; createdAt: number };

export function renderTheme(value: string | null): RenderTheme {
 if (value === null || value === 'auto') return 'auto';
 if (value === 'light' || value === 'dark') return value;
 throw new HttpError(400, 'theme must be auto, light or dark');
}

export async function latestRender(env: Env, row: DiagramRow, theme: RenderTheme, source: boolean) {
 const stamp = await workspaceStamp(env, row.space);
 const bundle = await dependencyBundle(env, row);
 const files = bundle.files;
 const renderIdentity = bundle.identity;
 if (!renderIdentity) throw new HttpError(500, 'dependency identity unavailable');
 const compiled = compile(files, row.name);
 if (compiled.doc.nodes.length > 1000) throw new HttpError(413, "The viewer supports at most 1,000 nodes. Split this diagram into smaller views.");
 const digest = await dependencyDigest(files, row.name);
 if (!digest) throw new HttpError(422, 'This diagram has errors, so there is nothing to show.');
 // Validate the currently stored client scene through R2 HEAD before cache lookup so
 // a scene replaced under the same workspace stamp/source revision invalidates the
 // cached SVG. Full body parsing is deliberately deferred to the render path.
 const sceneKey = clientSceneKey(row.id, stamp);
 const bucket = env.BUCKET as unknown as { head?: (key: string) => Promise<any>; get: (key: string) => Promise<any> };
 const head = typeof bucket.head === 'function' ? await bucket.head(sceneKey) : await bucket.get(sceneKey);
 let clientSceneDigest: string | null = null;
 if (head) {
  const metadata = head.customMetadata as Record<string, string> | undefined;
  if (
   metadata?.workspaceStamp === stamp &&
   metadata?.sourceRevision === sourceRevision(row) &&
   metadata?.rendererVersion === RENDERER_VERSION &&
   typeof metadata?.sha256 === 'string'
  ) {
   clientSceneDigest = metadata.sha256;
  }
 }
 const identity = await renderIdentityHash({ diagramId: row.id, revision: sourceRevision(row), dependencyDigest: digest, rendererVersion: RENDERER_VERSION, presetId: 'raw', theme, format: 'svg', options: { source, fonts: true, background: true, clientSceneDigest } });
 const key = `renders/${row.id}/latest-${theme}-${source ? 'source' : 'image'}.svg`;
 const cached = await env.BUCKET.get(key);
 let svg: string | undefined;
 if (cached?.customMetadata?.identity === identity) {
  svg = await cached.text();
 } else {
  const scene = await readClientScene(env, row, stamp);
  if (scene) {
   svg = toSvg(scene, theme, { background: true, embedFonts: true, palette: paletteOf(compiled.doc.colors), metadata: source ? sourcePayload(compiled) : undefined });
  } else if (compiled.doc.nodes.length <= 40) {
   svg = await themeSvgFor(files, row.name, theme, source);
  } else {
   throw new HttpError(409, 'Render this diagram in the editor and save its preview before viewing it from the cloud.');
  }
 }
 if (!svg) throw new HttpError(422, 'This diagram has errors, so there is nothing to show.');
 if (stamp !== await workspaceStamp(env, row.space)) throw new HttpError(409, 'The workspace changed while rendering; retry with the latest revision.');
 if (cached?.customMetadata?.identity !== identity) await env.BUCKET.put(key, svg, { httpMetadata: { contentType: 'image/svg+xml' }, customMetadata: { identity } });
 return { svg, id: identity, files, dependencyDigest: digest, dependencyIdentity: renderIdentity };
}

export async function captureSnapshot(env: Env, user: User, diagramId: string, theme: Exclude<RenderTheme, "auto">, publish = false) {
 const row = await access(env, user, diagramId, 'write');
 const stamp = await workspaceStamp(env, row.space);
 if (publish && !row.share_token) throw new HttpError(409, 'Enable sharing before creating a public frozen capture.');
 const rendered = await latestRender(env, row, theme, false);
 const capturedIdentity = rendered.dependencyIdentity as CapturedDependencyIdentity;
 const manifestJson = JSON.stringify(capturedIdentity);
 const manifestDigest = await sha256(manifestJson);
 const shareHash = publish ? await sha256(row.share_token!) : null;
 const id = await renderIdentityHash({ diagramId, revision: sourceRevision(row), dependencyDigest: rendered.dependencyDigest, rendererVersion: RENDERER_VERSION, presetId: 'raw', theme, format: 'svg', options: { source: false, fonts: true, background: true, shareHash, dependencyManifestDigest: manifestDigest, captureProofVersion: CAPTURED_DEPENDENCY_IDENTITY_VERSION } });
 const previous = await env.DB.prepare('SELECT id FROM render_snapshots WHERE id = ?').bind(id).first();
 const key = `renders/${diagramId}/snapshots/${id}-${crypto.randomUUID()}.json`;
 if (!previous) {
   const body = JSON.stringify({ entry: row.name, files: rendered.files, svg: rendered.svg, theme });
   const size = new TextEncoder().encode(body).length;
   if (size > 8 * 1024 * 1024) throw new HttpError(413, 'This frozen capture exceeds the 8 MiB snapshot budget.');
   await env.BUCKET.put(key, body, { httpMetadata: { contentType: 'application/json' } });
   try {
     const current = await access(env, user, diagramId, 'write');
     if (sourceRevision(current) !== sourceRevision(row) || current.share_token !== row.share_token) throw new HttpError(409, 'The diagram changed while capturing; retry.');
     if (stamp !== await workspaceStamp(env, row.space)) throw new HttpError(409, 'The workspace changed while capturing; retry.');
     await env.DB.prepare('INSERT OR IGNORE INTO render_snapshots (id,diagram_id,space,revision,dependency_digest,renderer_version,theme,share_hash,storage_key,size,created_at,dependency_manifest) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
       .bind(id, diagramId, row.space, sourceRevision(row), rendered.dependencyDigest, RENDERER_VERSION, theme, shareHash, key, size, Date.now(), manifestJson).run();
     const owner = await env.DB.prepare("SELECT storage_key FROM render_snapshots WHERE id = ?").bind(id).first<{ storage_key: string }>();
     if (owner?.storage_key !== key) await env.BUCKET.delete(key);
   } catch (error) {
     const owner = await env.DB.prepare('SELECT storage_key FROM render_snapshots WHERE id = ?').bind(id).first<{ storage_key: string }>();
     if (owner?.storage_key !== key) await env.BUCKET.delete(key).catch(() => {});
     if (String(error).includes('snapshot_limit')) throw new HttpError(409, 'This diagram already has 50 frozen captures. Remove an unused capture first.');
     if (String(error).includes('snapshot_storage_limit')) throw new HttpError(413, 'This workspace has reached its 64 MiB frozen-capture storage limit.');
     throw error;
   }
 }
 return { id, diagramId, revision: sourceRevision(row), policy: 'pinned' as const, theme, viewer: `/view/${diagramId}?snapshot=${id}`, svg: publish ? `/s/${row.share_token}.svg?snapshot=${id}` : `/api/diagrams/${diagramId}/viewer.svg?snapshot=${id}`, public: publish, ...(publish ? { shareViewer: `/s/${row.share_token}?snapshot=${id}` } : {}) };
}

export async function readSnapshot(env: Env, row: DiagramRow, id: string, shareToken?: string): Promise<Snapshot> {
 if (!/^[\w-]{43}$/.test(id)) throw new HttpError(404, 'Frozen capture not found.');
 const record = await env.DB.prepare('SELECT * FROM render_snapshots WHERE id = ? AND diagram_id = ?').bind(id, row.id).first<SnapshotRow>();
 if (!record || shareToken !== undefined && record.share_hash !== await sha256(shareToken)) throw new HttpError(404, 'Frozen capture not found.');
 const object = await env.BUCKET.get(record.storage_key);
 if (!object) throw new HttpError(410, 'This frozen capture is no longer available.');
 const data = await object.json<{ entry: string; files: Record<string,string>; svg: string; theme: RenderTheme }>();
 return { id, entry: data.entry, files: data.files, svg: data.svg, theme: data.theme, createdAt: record.created_at };
}

export async function readSnapshotIdentity(env: Env, diagramId: string, snapshotId: string): Promise<CapturedDependencyIdentity | null> {
 if (!/^[\w-]{43}$/.test(snapshotId)) return null;
 const record = await env.DB.prepare('SELECT space, revision, dependency_manifest FROM render_snapshots WHERE id = ? AND diagram_id = ?').bind(snapshotId, diagramId).first<{ space: string; revision: string; dependency_manifest: string | null }>();
 if (!record || !record.dependency_manifest) return null;
 let parsed: unknown = null;
 if (record.dependency_manifest.length > 1024 * 1024) return null;
 try { parsed = JSON.parse(record.dependency_manifest); } catch { return null; }
 const context = { diagramId, space: record.space, revision: record.revision };
 return parseCapturedDependencyIdentity(parsed, context);
}

export async function listSnapshots(env: Env, user: User, diagramId: string) {
  const row = await access(env, user, diagramId, 'read');
  const { results } = await env.DB.prepare('SELECT id, revision, theme, created_at FROM render_snapshots WHERE diagram_id = ? ORDER BY created_at DESC, id ASC LIMIT 50').bind(row.id).all<Pick<SnapshotRow, 'id' | 'revision' | 'theme' | 'created_at'>>();
  return Promise.all(results.map(async (record) => ({ id: record.id, revision: await sha256(record.revision), theme: record.theme, createdAt: record.created_at })));
}

export async function privateSnapshot(env: Env, user: User, diagramId: string, id: string) {
 return readSnapshot(env, await access(env, user, diagramId, 'read'), id);
}
export async function publicSnapshot(env: Env, token: string, id: string) {
 requireV1Publishing(env);
 return readSnapshot(env, await sharedDiagram(env, token), id, token);
}
export async function deleteSnapshot(env: Env, user: User, diagramId: string, id: string) {
 const row = await access(env, user, diagramId, 'write');
 await readSnapshot(env, row, id);
 const record = await env.DB.prepare('SELECT storage_key FROM render_snapshots WHERE diagram_id = ? AND id = ?').bind(diagramId, id).first<{storage_key: string}>();
 try {
   await env.DB.prepare('DELETE FROM render_snapshots WHERE diagram_id = ? AND id = ?').bind(diagramId, id).run();
 } catch (error) {
   const message = String(error);
   if (message.includes('managed-delivery:snapshot-pinned')) throw new HttpError(409, 'this frozen capture is pinned by an active managed delivery');
   throw error;
 }
 if (record) await env.BUCKET.delete(record.storage_key);
}
