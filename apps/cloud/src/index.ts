import { layoutOptimizerEnabled, requireLayoutOptimizer, requireV1Publishing, v1Publishing } from "./features.ts";
import { optimizeSaved } from "./optimize.ts";
import { previewChanges } from "./preview.ts";
import { captureSnapshot, deleteSnapshot, latestRender, listSnapshots, privateSnapshot, publicSnapshot, renderTheme } from "./render-snapshots.ts";
import { storeClientScene } from "./client-render.ts";
import { createPublicationDraft, deletePublicationDraft, listPublicationDrafts, readPublicationDraft } from "./publications.ts";
import { createManagedDelivery, getManagedDelivery, getManagedDeliveryUrls, listManagedDeliveries, readManagedDeliveryArtifact, readPublicManagedDeliveryArtifact, refreshManagedDelivery, reissueManagedDelivery, revokeManagedDelivery } from "./managed-deliveries.ts";
import { sha256 } from "./crypto.ts";
import { BadRequest, ExportPreviewLimitError, MAX_OPTIMIZE_BODY_BYTES, OptimizeLimitError, formatSource, importAny, importFromMermaid, mermaidFor, optimizeRequest, type OptimizeOutcome, prepareExport, presetExportAvailable, previewExport, readExportPreviewRequest, readPngRequest, readRenderRequest, render } from "@dg/api";
import { beginGoogle, currentUser, devLogin, finishGoogle, googleConfigured, logout, requireUser, adminLogin, adminConfigured, adminLoginPage } from "./auth.ts";
import {
  access,
  createDiagram,
  diagramHeader,
  deleteDiagram,
  listDiagrams,
  listVersions,
  readCurrent,
  readName,
  readSource,
  readVersion,
  renameDiagram,
  renderKey,
  RevisionConflictError,
  saveDiagram,
  setShare,
  sharedDiagram,
  spaceFiles,
  summary,
  thumbnail,
} from "./diagrams.ts";
import { readSpace } from "./spaces.ts";
import { compile } from "@dg/core/portable";
import {
  acceptInvite,
  createInvite,
  createTeam,
  deleteTeam,
  describeInvite,
  listInvites,
  listMembers,
  listTeams,
  readInviteRole,
  readMemberRole,
  readTeamName,
  removeMember,
  renameTeam,
  revokeInvite,
  setMemberRole,
} from "./teams.ts";
import { renderPresetFile as renderCloudPresetFile, renderRaster, themeSvgFor, viewerPng } from "./engine.ts";
import type { Env, Job } from "./env.ts";
import { HttpError, isLocal, json, readBody, readJson, sameOrigin } from "./http.ts";
import { renderStored, runJob } from "./jobs.ts";
import { drainDeliveryCleanup } from "./delivery-cleanup.ts";
import { copyShared, sharePage, sharedInfo } from "./share.ts";
import { canonicalRedirect, pageRoute, shellResponse, signInRedirect } from "./spa.ts";
import { handleMcp } from "./mcp.ts";
import { bearerUser, createToken, listTokens, readTokenName, revokeToken } from "./tokens.ts";
import { workspaceStamp } from "./render-cache.ts";
import { accountSummary } from "./accounts.ts";
import { enforceAccountRate, isVerifiedAdminRequest, limitIncomingRequest, limitPublicRequest } from "./rate-limit.ts";

type Route = (request: Request, env: Env, params: string[], ctx?: ExecutionContext) => Promise<Response>;

const DIAGRAM = "([0-9a-f-]{36})";
const SHARE_CACHE = "public, max-age=60";
const THUMB_CACHE = "private, max-age=300";
// Kept at the old fixture's 100/120 ratio (1.2 edges per node).
const RENDER_MAX_NODES = 40;
const RENDER_MAX_EDGES = 48;

function record(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new HttpError(400, "expected a JSON object");
  return body as Record<string, unknown>;
}

async function accountUser(request: Request, env: Env) {
  const user = await requireUser(request,env);
  if (!user.isAdmin) await enforceAccountRate(request,env,user.id);
  return user;
}

async function enforceExportRate(request: Request, env: Env): Promise<void> {
  if (await isVerifiedAdminRequest(request, env)) return;
  const result = await env.EXPORT_RATE_LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" });
  if (!result.success) throw new HttpError(429, "too many requests; try again in a minute", 60);
}

async function publicApi(handler: (body: unknown) => unknown, request: Request): Promise<Response> {
  try {
    return json(await handler(await readJson(request)));
  } catch (error) {
    if (error instanceof BadRequest) throw new HttpError(400, error.message);
    throw error;
  }
}

async function rasterResponse(request: Request): Promise<Response> {
  let fileRequest;
  try {
    fileRequest = readPngRequest(await readJson(request));
  } catch (error) {
    if (error instanceof BadRequest) throw new HttpError(400, error.message);
    throw error;
  }
  const result = await renderRaster(fileRequest);
  if ("bytes" in result) {
    const headers: Record<string, string> = { "content-type": result.contentType, "cache-control": "no-store" };
    if (result.warnings && result.warnings.length > 0) {
      headers["x-dg-export-warnings"] = encodeURIComponent(result.warnings.join("; "));
    }
    return new Response(result.bytes, { headers });
  }
  return json(result, 422);
}

function exportFilename(entry: string, extension: string): string {
  const leaf = entry.split(/[\\/]/).at(-1) ?? "diagram";
  const stem = leaf.replace(/\.dg$/i, "").normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 72) || "diagram";
  return `${stem}.${extension}`;
}

async function presetFileResponse(request: Request, env: Env): Promise<Response> {
  await enforceExportRate(request, env);
  requireV1Publishing(env);
  sameOrigin(request, env);
  await accountUser(request, env);

  const body = await readJson(request);
  let parsed: ReturnType<typeof readExportPreviewRequest>;
  try { parsed = readExportPreviewRequest(body); }
  catch (error) {
    if (error instanceof BadRequest) throw new HttpError(400, error.message);
    throw error;
  }
  if (parsed.format === "pdf") throw new HttpError(501, "PDF export isn't available in the cloud runtime; use a local export");
  if (!presetExportAvailable(parsed.preset, parsed.format, "cloud")) {
    throw new HttpError(501, "This preset's raster export is not available in the cloud runtime; use a local export or choose a cloud-enabled preset");
  }

  let prepared: Awaited<ReturnType<typeof prepareExport>>;
  try { prepared = await prepareExport(body, "cloud"); }
  catch (error) {
    if (error instanceof BadRequest) throw new HttpError(400, error.message);
    if (error instanceof ExportPreviewLimitError) throw new HttpError(error.status, error.message);
    throw error;
  }
  if (!prepared.ok) return json(prepared.response, 422);
  const file = await renderCloudPresetFile(prepared.compiled, prepared.scene, prepared.request.settings, prepared.plan);
  return new Response(file.bytes, { headers: {
    "content-type": file.contentType,
    "content-disposition": `attachment; filename="${exportFilename(prepared.request.entry, file.extension)}"`,
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "x-dg-export-warnings": encodeURIComponent(file.warnings.join("; ")),
  } });
}

async function optimizeResponse(run: () => Promise<OptimizeOutcome>): Promise<Response> {
  let outcome: OptimizeOutcome;
  try { outcome = await run(); }
  catch (error) {
    if (error instanceof BadRequest) throw new HttpError(400, error.message);
    if (error instanceof OptimizeLimitError) throw new HttpError(error.status, error.message);
    throw error;
  }
  return json(outcome, outcome.ok ? 200 : 422);
}

async function examples(request: Request, env: Env): Promise<Response> {
  const response = await env.ASSETS.fetch(new URL("/examples.json", request.url));
  if (!response.ok) throw new HttpError(503, "examples are not built; run pnpm build:reference");
  return json({ files: await response.json() });
}

function imageResponse(request: Request, body: BodyInit, type: string, etag: string, publicImage: boolean, warnings?: string[]): Response {
  const tag = `"${etag}"`;
  const headers: Record<string, string> = { "content-type": type, etag: tag, "cache-control": publicImage ? SHARE_CACHE : "private, no-store", "x-content-type-options": "nosniff", ...(type.startsWith("image/svg") ? { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src data:" } : {}) };
  if (warnings && warnings.length > 0) {
    headers["x-dg-export-warnings"] = encodeURIComponent(warnings.join("; "));
  }
  const matches = request.headers.get("if-none-match")?.split(",").map((item) => item.trim().replace(/^W\//, "")).includes(tag);
  return new Response(matches ? null : body, { status: matches ? 304 : 200, headers });
}

function matchesIfNoneMatch(request: Request, etag: string): boolean {
  const tag = `"${etag}"`;
  return request.headers.get("if-none-match")?.split(",").map((item) => item.trim().replace(/^W\//, "")).includes(tag) ?? false;
}

async function matchEdgeCache(request: Request): Promise<Response | null> {
  // Serve from cache first without calling sharedDiagram(env, token): a revoked share may stay visible at most 60 s, which the existing max-age already allows.
  if (typeof caches === "undefined" || !caches.default) return null;
  const cacheKey = new Request(request.url, { method: "GET" });
  const cached = await caches.default.match(cacheKey);
  if (!cached) return null;
  const tag = cached.headers.get("etag");
  if (tag) {
    const normalizedTag = tag.replace(/^W\//, "");
    const ifNoneMatch = request.headers.get("if-none-match");
    if (ifNoneMatch) {
      const tokens = ifNoneMatch.split(",").map((item) => item.trim().replace(/^W\//, ""));
      if (tokens.includes(normalizedTag) || tokens.includes("*")) {
        return new Response(null, { status: 304, headers: cached.headers });
      }
    }
  }
  return cached;
}

async function storeEdgeCache(request: Request, response: Response, ctx?: ExecutionContext): Promise<void> {
  if (typeof caches === "undefined" || !caches.default || response.status !== 200) return;
  const cacheKey = new Request(request.url, { method: "GET" });
  const put = caches.default.put(cacheKey, response.clone());
  if (ctx?.waitUntil) ctx.waitUntil(put);
  else await put;
}

async function sharedSvg(env: Env, token: string, request: Request, ctx?: ExecutionContext): Promise<Response> {
  // Authorize first (one D1 lookup) so a revoked or deleted share stops working at once;
  // the edge cache then skips the compile and raster work. Pinned snapshots can be revoked
  // on their own, so they always go through publicSnapshot.
  const row = await sharedDiagram(env, token);
  const params = new URL(request.url).searchParams;
  const pinned = params.get("snapshot");
  const cached = pinned ? null : await matchEdgeCache(request);
  if (cached) return cached;
  const result = pinned ? await publicSnapshot(env, token, pinned) : await latestRender(env, row, renderTheme(params.get("theme")), true);
  const response = imageResponse(request, result.svg, "image/svg+xml; charset=utf-8", result.id, true);
  await storeEdgeCache(request, response, ctx);
  return response;
}

async function sharedPng(env: Env, token: string, request: Request, ctx?: ExecutionContext): Promise<Response> {
  // Authorize first (one D1 lookup) so a revoked or deleted share stops working at once;
  // the edge cache then skips the compile and raster work. Pinned snapshots can be revoked
  // on their own, so they always go through publicSnapshot.
  const row = await sharedDiagram(env, token);
  const params = new URL(request.url).searchParams;
  const pinned = params.get("snapshot");
  const cached = pinned ? null : await matchEdgeCache(request);
  if (cached) return cached;
  if (pinned) {
    const snapshot = await publicSnapshot(env, token, pinned);
    const etag = await sha256(`${snapshot.id}:png`);
    if (matchesIfNoneMatch(request, etag)) {
      return imageResponse(request, "", "image/png", etag, true);
    }
    const response = imageResponse(request, (await viewerPng(snapshot.svg)) as BodyInit, "image/png", etag, true);
    await storeEdgeCache(request, response, ctx);
    return response;
  }
  const theme = renderTheme(params.get("theme"));
  const source = params.get("source") !== "0";
  const rendered = await latestRender(env, row, theme, source);
  const etag = await sha256(`${rendered.id}:png:${source}`);
  if (matchesIfNoneMatch(request, etag)) {
    return imageResponse(request, "", "image/png", etag, true);
  }
  const key = `renders/${row.id}/latest-${theme}-${source ? "source" : "image"}.png`;
  const cachedPng = await env.BUCKET.get(key);
  if (cachedPng?.customMetadata?.identity === etag) {
    const bytes = await cachedPng.arrayBuffer();
    const response = imageResponse(request, bytes, "image/png", etag, true);
    await storeEdgeCache(request, response, ctx);
    return response;
  }
  const image = await renderRaster({ files: rendered.files, entry: row.name, theme, source, scale: 2 });
  if (!("bytes" in image)) throw new HttpError(422, "This diagram has errors, so there is nothing to show.");
  await env.BUCKET.put(key, image.bytes, { httpMetadata: { contentType: "image/png" }, customMetadata: { identity: etag } });
  const response = imageResponse(request, image.bytes as BodyInit, image.contentType, etag, true, image.warnings);
  await storeEdgeCache(request, response, ctx);
  return response;
}

const routes: [string, RegExp, Route][] = [
  ["GET", /^\/api\/health$/, async (_request, env) => json({ ok: true, cloud: true, google: googleConfigured(env) })],
  ["GET", /^\/api\/account$/, async (request, env) => json(await accountSummary(env, await accountUser(request, env)))],
  ["GET", /^\/api\/me$/, async (request, env) => json({ cloud: true, user: (await currentUser(request, env)) ?? null, google: googleConfigured(env), v1: v1Publishing(env), layoutOptimizer: layoutOptimizerEnabled(env) })],
  ["POST", /^\/api\/render$/, async (request) => {
    let body: unknown;
    try { body = await readJson(request); }
    catch (error) { if (error instanceof BadRequest) throw new HttpError(400, error.message); throw error; }
    let parsed: ReturnType<typeof readRenderRequest>;
    try { parsed = readRenderRequest(body); }
    catch (error) { if (error instanceof BadRequest) throw new HttpError(400, error.message); throw error; }
    const compiled = compile(parsed.files, parsed.entry);
    const nodes = compiled.doc.nodes.length + compiled.used.nodes.length;
    const edges = compiled.doc.edges.length + compiled.used.edges.length;
    if (nodes > RENDER_MAX_NODES || edges > RENDER_MAX_EDGES) throw new HttpError(422, `render input too large: maximum ${RENDER_MAX_NODES} nodes and ${RENDER_MAX_EDGES} edges`);
    return json(await render(parsed));
  }],
  ["POST", /^\/api\/export-preview$/, async (request, env) => {
    await enforceExportRate(request, env);
    requireV1Publishing(env);
    sameOrigin(request, env);
    await accountUser(request, env);
    let preview;
    try { preview = await previewExport(await readJson(request), "cloud"); }
    catch (error) {
      if (error instanceof BadRequest) throw new HttpError(400, error.message);
      if (error instanceof ExportPreviewLimitError) throw new HttpError(error.status, error.message);
      throw error;
    }
    return json(preview, preview.ok ? 200 : 422);
  }],
  ["POST", /^\/api\/export-file$/, async (request, env) => presetFileResponse(request, env)],
  ["POST", /^\/api\/optimize$/, async (request, env) => {
    requireLayoutOptimizer(env);
    await enforceExportRate(request, env);
    sameOrigin(request, env);
    await accountUser(request, env);
    return optimizeResponse(async () => optimizeRequest(await readJson(request, MAX_OPTIMIZE_BODY_BYTES)));
  }],
  ["POST", new RegExp(`^/api/v1/diagrams/${DIAGRAM}/optimize$`), async (request, env, [id]) => {
    requireLayoutOptimizer(env);
    await enforceExportRate(request, env);
    sameOrigin(request, env);
    const user = await accountUser(request, env);
    return optimizeResponse(async () => optimizeSaved(env, user, id!, () => readJson(request, MAX_OPTIMIZE_BODY_BYTES)));
  }],
  ["POST", /^\/api\/format$/, async (request) => publicApi(formatSource, request)],
  ["POST", /^\/api\/mermaid$/, async (request) => publicApi(mermaidFor, request)],
  ["POST", /^\/api\/import$/, async (request) => publicApi(importAny, request)],
  ["POST", /^\/api\/import-mermaid$/, async (request) => publicApi(importFromMermaid, request)],
  ["POST", /^\/api\/(?:file|png)$/, async (request) => rasterResponse(request)],
  ["GET", /^\/api\/examples$/, async (request, env) => examples(request, env)],
  ["GET", /^\/auth\/google$/, async (request, env) => beginGoogle(request, env)],
  ["GET", /^\/auth\/google\/callback$/, async (request, env) => finishGoogle(request, env)],
  ["POST", /^\/auth\/dev$/, async (request, env) => devLogin(request, env)],
  ["GET", /^\/auth\/login$/, async (_request, env) => adminLoginPage(env)],
  ["POST", /^\/auth\/login$/, async (request, env) => adminLogin(request, env)],
  [
    "POST",
    /^\/auth\/logout$/,
    async (request, env) => {
      sameOrigin(request, env);
      return logout(request, env);
    },
  ],
  [
    "GET",
    /^\/api\/diagrams$/,
    async (request, env) => {
      const user = await accountUser(request, env);
      const params = new URL(request.url).searchParams;
      return json(await listDiagrams(env, user, readSpace(params.get("space"), user), params.get("sources") === "1"));
    },
  ],
  [
    "POST",
    /^\/api\/diagrams$/,
    async (request, env) => {
      sameOrigin(request, env);
      const user = await accountUser(request, env);
      const body = record(await readJson(request));
      const idempotencyKey = body.idempotencyKey ?? body.idempotency_key ?? request.headers.get("idempotency-key");
      return json(await createDiagram(env, user, readSpace(body.space, user), readName(body.name), readSource(body.source), idempotencyKey), 201);
    },
  ],
  [
    "GET",
    new RegExp(`^/api/diagrams/${DIAGRAM}$`),
    async (request, env, [id]) => {
      const row = await access(env, await accountUser(request, env), id!, "read");
      return json({ ...summary(row), role: row.role, source: await readCurrent(env, row) });
    },
  ],
  ["POST", new RegExp(`^/api/v1/diagrams/${DIAGRAM}/preview-edit$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    sameOrigin(request, env);
    return json(await previewChanges(env, await accountUser(request, env), id!, await readJson(request)));
  }],
  ["POST", new RegExp(`^/api/diagrams/${DIAGRAM}/snapshots$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    sameOrigin(request, env);
    const user = await accountUser(request, env);
    const body = record(await readJson(request));
    if (body.theme !== "light" && body.theme !== "dark") throw new HttpError(400, "Choose light or dark for a frozen capture.");
    if (body.public !== undefined && typeof body.public !== "boolean") throw new HttpError(400, "public must be a boolean.");
    return json(await captureSnapshot(env, user, id!, body.theme, body.public === true), 201);
  }],
  ["GET", new RegExp(`^/api/diagrams/${DIAGRAM}/snapshots$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    return json({ snapshots: await listSnapshots(env, await accountUser(request, env), id!) });
  }],
  ["DELETE", new RegExp(`^/api/diagrams/${DIAGRAM}/snapshots/([\\w-]{43})$`), async (request, env, [id, snapshot]) => {
    requireV1Publishing(env);
    sameOrigin(request, env);
    await deleteSnapshot(env, await accountUser(request, env), id!, snapshot!);
    return new Response(null, { status: 204 });
  }],
  ["GET", new RegExp(`^/api/v1/diagrams/${DIAGRAM}/publications$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    const user = await accountUser(request, env);
    const row = await access(env, user, id!, "read");
    return json({ drafts: await listPublicationDrafts(env, user, id!), diagram: { id: row.id, name: row.name, title: row.title, role: row.role } });
  }],
  ["POST", new RegExp(`^/api/v1/diagrams/${DIAGRAM}/publications$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    sameOrigin(request, env);
    return json({ draft: await createPublicationDraft(env, await accountUser(request, env), id!, await readJson(request)) }, 201);
  }],
  ["GET", new RegExp(`^/api/v1/publications/${DIAGRAM}$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    return json({ draft: await readPublicationDraft(env, await accountUser(request, env), id!) });
  }],
  ["DELETE", new RegExp(`^/api/v1/publications/${DIAGRAM}$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    sameOrigin(request, env);
    await deletePublicationDraft(env, await accountUser(request, env), id!);
    return new Response(null, { status: 204 });
  }],
  ["GET", new RegExp(`^/api/v1/diagrams/${DIAGRAM}/deliveries$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    const user = await accountUser(request, env);
    const row = await access(env, user, id!, "read");
    const params = new URL(request.url).searchParams;
    const cursor = params.get("cursor");
    if (cursor !== null && (cursor.length < 3 || cursor.length > 256)) throw new HttpError(400, "cursor must be a bounded string");
    let limit: number | undefined;
    const rawLimit = params.get("limit");
    if (rawLimit !== null) {
      const trimmed = rawLimit.trim();
      if (trimmed === "") throw new HttpError(400, "limit must be an integer from 1 to 100");
      const parsed = Number(trimmed);
      if (!Number.isInteger(parsed) || parsed < 1) throw new HttpError(400, "limit must be an integer from 1 to 100");
      limit = parsed;
    }
    const result = await listManagedDeliveries(env, user, id!, { cursor: cursor ?? undefined, limit });
    return json({ deliveries: result.items, items: result.items, nextCursor: result.nextCursor, diagram: { id: row.id, name: row.name, title: row.title, role: row.role } });
  }],
  ["POST", new RegExp(`^/api/v1/diagrams/${DIAGRAM}/deliveries$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    sameOrigin(request, env);
    return json({ delivery: await createManagedDelivery(env, await accountUser(request, env), id!, await readJson(request)) }, 201);
  }],
  ["GET", new RegExp(`^/api/v1/deliveries/${DIAGRAM}$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    return json({ delivery: await getManagedDelivery(env, await accountUser(request, env), id!) });
  }],
  ["GET", new RegExp(`^/api/v1/deliveries/${DIAGRAM}/urls$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    const result = await getManagedDeliveryUrls(env, await accountUser(request, env), id!);
    return json({ ...result, urls: result });
  }],
  ["POST", new RegExp(`^/api/v1/deliveries/${DIAGRAM}/refresh$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    sameOrigin(request, env);
    return json({ delivery: await refreshManagedDelivery(env, await accountUser(request, env), id!, await readJson(request)) });
  }],
  ["POST", new RegExp(`^/api/v1/deliveries/${DIAGRAM}/reissue$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    sameOrigin(request, env);
    return json({ delivery: await reissueManagedDelivery(env, await accountUser(request, env), id!, await readJson(request)) });
  }],
  ["POST", new RegExp(`^/api/v1/deliveries/${DIAGRAM}/revoke$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    sameOrigin(request, env);
    return json({ delivery: await revokeManagedDelivery(env, await accountUser(request, env), id!, await readJson(request)) });
  }],
  ["GET", new RegExp(`^/api/diagrams/${DIAGRAM}/viewer$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    const user = await accountUser(request, env);
    const row = await access(env, user, id!, "read");
    const snapshot = new URL(request.url).searchParams.get("snapshot");
    const frozen = snapshot ? await privateSnapshot(env, user, id!, snapshot) : undefined;
    const suffix = snapshot ? `?snapshot=${encodeURIComponent(snapshot)}` : "";
    return json({ ...summary(row), role: row.role, ...(frozen ? { snapshot, theme: frozen.theme, name: frozen.entry, ...diagramHeader(frozen.files[frozen.entry] ?? ""), updatedAt: frozen.createdAt } : {}), svgUrl: `/api/diagrams/${id}/viewer.svg${suffix}`, pngUrl: `/api/diagrams/${id}/viewer.png${suffix}` });
  }],
  ["GET", new RegExp(`^/api/diagrams/${DIAGRAM}/viewer\\.(svg|png)$`), async (request, env, [id, format]) => {
    requireV1Publishing(env);
    const user = await accountUser(request, env);
    const row = await access(env, user, id!, "read");
    const params = new URL(request.url).searchParams;
    const snapshot = params.get("snapshot");
    const rendered = snapshot ? await privateSnapshot(env, user, id!, snapshot) : await latestRender(env, row, renderTheme(params.get("theme")), false);
    if (format === "png") return imageResponse(request, await viewerPng(rendered.svg) as BodyInit, "image/png", await sha256(`${rendered.id}:png`), false);
    return imageResponse(request, rendered.svg, "image/svg+xml; charset=utf-8", rendered.id, false);
  }],
  [
    "POST",
    new RegExp(`^/api/diagrams/${DIAGRAM}/client-scene$`),
    async (request, env, [id]) => {
      sameOrigin(request, env);
      const user = await accountUser(request, env);
      const body = record(await readJson(request, 1050000));
      const keys = Object.keys(body);
      if (keys.length !== 2 || !keys.includes("revision") || !keys.includes("scene")) throw new HttpError(400, "body must contain exactly revision and scene");
      if (typeof body.revision !== "string") throw new HttpError(400, "revision must be a string");
      if (typeof body.scene !== "object" || body.scene === null || Array.isArray(body.scene)) throw new HttpError(400, "scene must be an object");
      await storeClientScene(env, user, id!, body.revision, body.scene);
      return json({ ok: true });
    },
  ],
  [
    "PUT",
    new RegExp(`^/api/diagrams/${DIAGRAM}$`),
    async (request, env, [id]) => {
      sameOrigin(request, env);
      const user = await accountUser(request, env);
      const body = record(await readJson(request));
      const ifMatch = request.headers.get("if-match");
      const expectedRevision = body.revision ?? body.expectedRevision ?? (ifMatch ? ifMatch.replace(/^"|"$/g, "") : undefined);
      const idempotencyKey = body.idempotencyKey ?? body.idempotency_key ?? request.headers.get("idempotency-key");
      return json(await saveDiagram(env, user, id!, readSource(body.source), body.version, body.checkpoint === true, expectedRevision, idempotencyKey));
    },
  ],
  [
    "PATCH",
    new RegExp(`^/api/diagrams/${DIAGRAM}$`),
    async (request, env, [id]) => {
      sameOrigin(request, env);
      const user = await accountUser(request, env);
      return json(await renameDiagram(env, user, id!, readName(record(await readJson(request)).name)));
    },
  ],
  [
    "DELETE",
    new RegExp(`^/api/diagrams/${DIAGRAM}$`),
    async (request, env, [id]) => {
      sameOrigin(request, env);
      await deleteDiagram(env, await accountUser(request, env), id!);
      return new Response(null, { status: 204 });
    },
  ],
  [
    "GET",
    new RegExp(`^/api/diagrams/${DIAGRAM}/thumb$`),
    async (request, env, [id]) => {
      const user = await accountUser(request,env);
      let object;
      try { object = await thumbnail(env,user,id!); }
      catch (error) {
        if (!(error instanceof HttpError) || error.status !== 404) throw error;
        const row = await access(env,user,id!,"read");
        await renderStored(env,row,true);
        object = await thumbnail(env,user,id!);
      }
      return new Response(object.body, { headers: { "content-type": "image/png", "cache-control": THUMB_CACHE } });
    },
  ],
  ["GET", new RegExp(`^/api/diagrams/${DIAGRAM}/versions$`), async (request, env, [id]) => json({ versions: await listVersions(env, await accountUser(request, env), id!) })],
  [
    "GET",
    new RegExp(`^/api/diagrams/${DIAGRAM}/versions/(\\d+)$`),
    async (request, env, [id, version]) => json({ source: await readVersion(env, await accountUser(request, env), id!, Number(version)) }),
  ],
  [
    "POST",
    new RegExp(`^/api/diagrams/${DIAGRAM}/share$`),
    async (request, env, [id]) => {
      sameOrigin(request, env);
      const user = await accountUser(request, env);
      const token = await setShare(env, user, id!, record(await readJson(request)).on === true);
      return json({ token, url: token ? `${env.APP_URL}/s/${token}` : null });
    },
  ],
  ["GET", /^\/api\/teams$/, async (request, env) => json({ teams: await listTeams(env, await accountUser(request, env)) })],
  [
    "POST",
    /^\/api\/teams$/,
    async (request, env) => {
      sameOrigin(request, env);
      const user = await accountUser(request, env);
      return json(await createTeam(env, user, readTeamName(record(await readJson(request)).name)), 201);
    },
  ],
  [
    "PATCH",
    new RegExp(`^/api/teams/${DIAGRAM}$`),
    async (request, env, [id]) => {
      sameOrigin(request, env);
      await renameTeam(env, await accountUser(request, env), id!, readTeamName(record(await readJson(request)).name));
      return new Response(null, { status: 204 });
    },
  ],
  [
    "DELETE",
    new RegExp(`^/api/teams/${DIAGRAM}$`),
    async (request, env, [id]) => {
      sameOrigin(request, env);
      await deleteTeam(env, await accountUser(request, env), id!);
      return new Response(null, { status: 204 });
    },
  ],
  ["GET", new RegExp(`^/api/teams/${DIAGRAM}/members$`), async (request, env, [id]) => json({ members: await listMembers(env, await accountUser(request, env), id!) })],
  [
    "PATCH",
    new RegExp(`^/api/teams/${DIAGRAM}/members/([\\w-]{1,64})$`),
    async (request, env, [id, userId]) => {
      sameOrigin(request, env);
      await setMemberRole(env, await accountUser(request, env), id!, userId!, readMemberRole(record(await readJson(request)).role));
      return new Response(null, { status: 204 });
    },
  ],
  [
    "DELETE",
    new RegExp(`^/api/teams/${DIAGRAM}/members/([\\w-]{1,64})$`),
    async (request, env, [id, userId]) => {
      sameOrigin(request, env);
      await removeMember(env, await accountUser(request, env), id!, userId!);
      return new Response(null, { status: 204 });
    },
  ],
  ["GET", new RegExp(`^/api/teams/${DIAGRAM}/invites$`), async (request, env, [id]) => json({ invites: await listInvites(env, await accountUser(request, env), id!) })],
  [
    "POST",
    new RegExp(`^/api/teams/${DIAGRAM}/invites$`),
    async (request, env, [id]) => {
      sameOrigin(request, env);
      const invite = await createInvite(env, await accountUser(request, env), id!, readInviteRole(record(await readJson(request)).role));
      return json({ ...invite, url: `${env.APP_URL}/teams?invite=${invite.token}` }, 201);
    },
  ],
  [
    "DELETE",
    new RegExp(`^/api/teams/${DIAGRAM}/invites/${DIAGRAM}$`),
    async (request, env, [id, inviteId]) => {
      sameOrigin(request, env);
      await revokeInvite(env, await accountUser(request, env), id!, inviteId!);
      return new Response(null, { status: 204 });
    },
  ],
  ["GET", /^\/api\/invites\/([\w-]{20,64})$/, async (request, env, [token]) => json(await describeInvite(env, token!, await currentUser(request, env)))],
  [
    "POST",
    /^\/api\/invites\/([\w-]{20,64})\/accept$/,
    async (request, env, [token]) => {
      sameOrigin(request, env);
      return json(await acceptInvite(env, token!, await accountUser(request, env)));
    },
  ],
  ["GET", /^\/api\/tokens$/, async (request, env) => json({ tokens: await listTokens(env, await accountUser(request, env)) })],
  [
    "POST",
    /^\/api\/tokens$/,
    async (request, env) => {
      sameOrigin(request, env);
      const user = await accountUser(request, env);
      return json(await createToken(env, user, readTokenName(record(await readJson(request)).name)), 201);
    },
  ],
  [
    "DELETE",
    new RegExp(`^/api/tokens/${DIAGRAM}$`),
    async (request, env, [id]) => {
      sameOrigin(request, env);
      await revokeToken(env, await accountUser(request, env), id!);
      return new Response(null, { status: 204 });
    },
  ],
  ["GET", /^\/s\/([\w-]{16,40})\.png$/, async (request, env, [token], ctx) => sharedPng(env, token!, request, ctx)],
  ["GET", /^\/s\/([\w-]{16,40})\.svg$/, async (request, env, [token], ctx) => sharedSvg(env, token!, request, ctx)],
  ["GET", /^\/embed\/([\w-]{16,40})$/, async (request, env, [token]) => { requireV1Publishing(env); return sharePage(request, env, token!); }],
  ["GET", /^\/p\/([A-Za-z0-9_-]{43})\.svg$/, async (request, env, [token]) => {
    requireV1Publishing(env);
    const { object, etag } = await readPublicManagedDeliveryArtifact(env, token!);
    const normalizedEtag = etag.startsWith('"') ? etag : `"${etag}"`;
    const ifNoneMatch = request.headers.get("if-none-match");
    const matches = ifNoneMatch?.split(",").map((item) => item.trim().replace(/^W\//, "")).includes(normalizedEtag) ?? false;
    return new Response(matches ? null : object.body, { status: matches ? 304 : 200, headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "etag": normalizedEtag,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src data:",
    } });
  }],
  ["GET", /^\/p\/([A-Za-z0-9_-]{43})$/, async (request, env, [token]) => {
    requireV1Publishing(env);
    await readPublicManagedDeliveryArtifact(env, token!);
    return shellResponse(env, request, { private: false });
  }],
  ["GET", new RegExp(`^/deliveries/${DIAGRAM}/view$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    const user = await currentUser(request, env);
    if (!user) return signInRedirect(`/deliveries/${id}/view`);
    await readManagedDeliveryArtifact(env, user, id!);
    return shellResponse(env, request, { private: true });
  }],
  ["GET", new RegExp(`^/api/v1/deliveries/${DIAGRAM}/viewer\\.svg$`), async (request, env, [id]) => {
    requireV1Publishing(env);
    const user = await accountUser(request, env);
    const { object, etag } = await readManagedDeliveryArtifact(env, user, id!);
    const normalizedEtag = etag.startsWith('"') ? etag : `"${etag}"`;
    const ifNoneMatch = request.headers.get("if-none-match");
    const matches = ifNoneMatch?.split(",").map((item) => item.trim().replace(/^W\//, "")).includes(normalizedEtag) ?? false;
    return new Response(matches ? null : object.body, { status: matches ? 304 : 200, headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "etag": normalizedEtag,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src data:",
    } });
  }],
  ["GET", /^\/s\/([\w-]{16,40})$/, async (request, env, [token]) => sharePage(request, env, token!)],
  ["GET", /^\/api\/shared\/([\w-]{16,40})$/, async (request, env, [token]) => json(await sharedInfo(env, token!, await currentUser(request, env), new URL(request.url).searchParams.get("snapshot")))],
  [
    "POST",
    /^\/api\/shared\/([\w-]{16,40})\/copy$/,
    async (request, env, [token]) => {
      sameOrigin(request, env);
      return json(await copyShared(env, token!, await accountUser(request, env), new URL(request.url).searchParams.get("snapshot")), 201);
    },
  ],
];

async function mcp(request: Request, env: Env): Promise<Response> {
  const user = await bearerUser(request, env);
  if (!user) {
    return json({ error: "send an access token: Authorization: Bearer dg_… (create one on the Agents page)" }, 401, { "www-authenticate": 'Bearer realm="dg"' });
  }
  if (!user.isAdmin) await enforceAccountRate(request,env,user.id);
  const bounded = request.method === "POST" ? new Request(request, {body: await readBody(request)}) : request;
  return handleMcp(bounded, env, user);
}

async function route(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === "/mcp") return mcp(request, env);
  for (const [method, pattern, handler] of routes) {
    const match = pattern.exec(path);
    if (match && (method === request.method || (request.method === "HEAD" && method === "GET" && (path.startsWith("/s/") || path.startsWith("/p/") || path.startsWith("/deliveries/"))))) return handler(request, env, match.slice(1), ctx);
  }
  if (/^\/(?:api|auth|s|mcp|p)(?:\/|$)/.test(path)) throw new HttpError(404, "not found");
  const page = pageRoute(path);
  if (page.kind !== "asset" && request.method !== "GET" && request.method !== "HEAD") throw new HttpError(405, "method not allowed");
  if (page.kind === "redirect") {
    if (page.protected) {
      // A signed-in page never leaks through an old link either: check the account first.
      const user = await currentUser(request, env);
      if (!user) return signInRedirect(`${page.path}${url.search}${url.hash}`);
    }
    return canonicalRedirect(page.path, `${url.search}${url.hash}`);
  }
  if (page.kind === "shell") {
    if (page.protected) {
      // The account is checked here, on the server: the client router is never the gate.
      const user = await currentUser(request, env);
      if (!user) return signInRedirect(`${path}${url.search}${url.hash}`);
    }
    return shellResponse(env, request, { private: page.protected });
  }
  return env.ASSETS.fetch(request);
}

function secured(response: Response, request: Request, env: Env): Response {
  const headers = new Headers(response.headers);
  headers.set("x-content-type-options", "nosniff");
  const publicEmbed = response.status === 200 && (/^\/embed\/[\w-]{16,40}$/.test(new URL(request.url).pathname) || /^\/p\/[\w-]{43}$/.test(new URL(request.url).pathname));
  if (publicEmbed) headers.delete("x-frame-options");
  else headers.set("x-frame-options", "DENY");
  // Native form POSTs from a no-referrer document carry an opaque Origin.
  // Keep the login document same-origin so the existing CSRF check can verify it.
  const loginDocument = request.method === "GET" && new URL(request.url).pathname === "/auth/login" && response.status === 200;
  headers.set("referrer-policy", loginDocument ? "same-origin" : "no-referrer");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  const policy = headers.get("content-security-policy");
  headers.set("content-security-policy", `${policy ? `${policy}; ` : ""}frame-ancestors ${publicEmbed ? (isLocal(new URL(env.APP_URL)) ? "https: http://localhost:* http://127.0.0.1:*" : "https:") : "'none'"}; object-src 'none'; base-uri 'self'`);
  if (env.APP_URL.startsWith("https://") && new URL(request.url).protocol === "https:") headers.set("strict-transport-security", "max-age=31536000");
  return new Response(request.method === "HEAD" ? null : response.body, {status:response.status,statusText:response.statusText,headers});
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    try {
      const limited = (await limitIncomingRequest(request, env)) ?? (await limitPublicRequest(request, env));
      if (limited) return secured(limited,request,env);
      const response = await route(request, env, ctx);
      return secured(response,request,env);
    } catch (error) {
      if (error instanceof HttpError) {
        const body: Record<string, unknown> = { error: error.message };
        if (error instanceof RevisionConflictError) {
          body.code = error.code;
          body.currentRevision = error.currentRevision;
          body.currentVersion = error.currentVersion;
          body.diff = error.diff;
        }
        const response = json(body, error.status, error.retryAfter ? { "retry-after": String(error.retryAfter) } : {});
        return secured(response,request,env);
      }
      console.error(JSON.stringify({ event: "request.failed", path: new URL(request.url).pathname, error: String(error) }));
      const response = json({ error: "something went wrong" }, 500);
      return secured(response,request,env);
    }
  },
  async queue(batch, env): Promise<void> {
    for (const message of batch.messages) {
      try {
        await runJob(env, message.body);
        message.ack();
      } catch (error) {
        console.error(JSON.stringify({ event: "job.failed", job: message.body, error: String(error) }));
        if (error instanceof HttpError && [400,413,422].includes(error.status)) message.ack();
        else message.retry();
      }
    }
  },
  async scheduled(controller, env, ctx): Promise<void> {
    const task = drainDeliveryCleanup(env, { limit: 100 });
    if (ctx?.waitUntil) ctx.waitUntil(task);
    else await task;
  },
} satisfies ExportedHandler<Env, Job>;
