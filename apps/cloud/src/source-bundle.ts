import { compile, normalisePath, type Files } from "@dg/core/portable";
import { currentObject, sourceRevision, type DiagramRow } from "./diagrams.ts";
import { HttpError } from "./http.ts";
import type { Env } from "./env.ts";
import { sha256 } from "./crypto.ts";

export type SourceLimit = { bytes: number; message: string };
export const RENDER_SOURCE_LIMIT: SourceLimit = { bytes: 4 * 1024 * 1024, message: 'The diagram and its dependencies exceed the 4 MiB render budget.' };

export const CAPTURED_DEPENDENCY_IDENTITY_VERSION = 1;

export type CapturedDependencyEntry = {
  diagramId: string;
  originalSpace: string;
  path: string;
  revision: string;
  version: number;
  sourceDigest: string;
};

export type CapturedDependencyIdentity = {
  version: 1;
  persisted: true;
  entryPath: string;
  entries: CapturedDependencyEntry[];
};

export type DependencyBundle = { files: Record<string, string>; identity: CapturedDependencyIdentity | null };

const MAX_IDENTITY_STRINGS = 4096;

function isNonEmptyBoundedString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_IDENTITY_STRINGS;
}

function isNormalizedPath(value: string): boolean {
  return value === normalisePath(value) && !value.startsWith('/');
}

function isSafeIdentityVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export type CapturedDependencyIdentityContext = {
  diagramId: string;
  space: string;
  revision: string;
  entryPath?: string;
};

function isContext(value: unknown): value is CapturedDependencyIdentityContext {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (!isNonEmptyBoundedString(record.diagramId)) return false;
  if (!isNonEmptyBoundedString(record.space)) return false;
  if (!isNonEmptyBoundedString(record.revision)) return false;
  if (record.entryPath !== undefined) {
    if (!isNonEmptyBoundedString(record.entryPath)) return false;
    if (!isNormalizedPath(record.entryPath as string)) return false;
  }
  if (Object.keys(record).length > 4) return false;
  return true;
}

export async function dependencyBundle(env: Env, row: DiagramRow, overrides: Files = {}, limit: SourceLimit = RENDER_SOURCE_LIMIT): Promise<DependencyBundle> {
 const { results } = await env.DB.prepare('SELECT * FROM diagrams WHERE space = ? ORDER BY name').bind(row.space).all<DiagramRow>();
 const rows = new Map(results.map((file) => [file.name, file]));
 if (rows.has(row.name) && sourceRevision(rows.get(row.name)!) !== sourceRevision(row)) throw new HttpError(409, 'The diagram changed; reload before previewing.');
 const files: Record<string,string> = {};
 const loading = new Set<string>();
 const collected: CapturedDependencyEntry[] = [];
 let bytes = 0;
 const hasOverrides = Object.keys(overrides).length > 0;
 async function visit(name: string): Promise<void> {
   if (loading.has(name)) return;
   loading.add(name);
   const stored = rows.get(name);
   if (overrides[name] === undefined && !stored) return;
   if (Object.keys(files).length >= 64) throw new HttpError(413, 'A render can use at most 64 files. Split this view into smaller views.');
   let source = overrides[name];
   const override = source !== undefined;
   if (source === undefined) {
     const object = await currentObject(env, stored!);
     if (object.size > limit.bytes - bytes) throw new HttpError(413, limit.message);
     source = await object.text();
   }
   bytes += new TextEncoder().encode(source).length;
   if (bytes > limit.bytes) throw new HttpError(413, limit.message);
   files[name] = source;
   if (!override && stored) {
     const digest = await sha256(source);
     collected.push({
       diagramId: stored.id,
       originalSpace: stored.space,
       path: name,
       revision: sourceRevision(stored),
       version: stored.version,
       sourceDigest: digest,
     });
   }
   for (const use of compile({ [name]: source }, name).doc.uses) await visit(normalisePath(use, name));
 }
 await visit(row.name);
 const persisted = !hasOverrides && collected.length === Object.keys(files).length && collected.every((entry) => rows.has(entry.path));
 const identity: CapturedDependencyIdentity | null = persisted
   ? {
       version: CAPTURED_DEPENDENCY_IDENTITY_VERSION,
       persisted: true,
       entryPath: row.name,
       entries: collected,
     }
   : null;
 return { files, identity };
}

export async function dependencyFiles(env: Env, row: DiagramRow, overrides: Files = {}, limit: SourceLimit = RENDER_SOURCE_LIMIT): Promise<Record<string,string>> {
 const bundle = await dependencyBundle(env, row, overrides, limit);
 return bundle.files;
}

export function parseCapturedDependencyIdentity(value: unknown, context?: unknown): CapturedDependencyIdentity | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const topKeys = Object.keys(record).sort();
  if (topKeys.join(',') !== ['entries','entryPath','persisted','version'].sort().join(',')) return null;
  if (record.version !== CAPTURED_DEPENDENCY_IDENTITY_VERSION) return null;
  if (record.persisted !== true) return null;
  if (!isNonEmptyBoundedString(record.entryPath)) return null;
  if (!isNormalizedPath(record.entryPath as string)) return null;
  if (!Array.isArray(record.entries)) return null;
  const entriesRaw = record.entries as unknown[];
  if (entriesRaw.length < 1 || entriesRaw.length > 64) return null;
  const entries: CapturedDependencyEntry[] = [];
  const ids = new Set<string>();
  const paths = new Set<string>();
  for (const item of entriesRaw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const entryRecord = item as Record<string, unknown>;
    const entryKeys = Object.keys(entryRecord).sort();
    if (entryKeys.join(',') !== ['diagramId','originalSpace','path','revision','sourceDigest','version'].sort().join(',')) return null;
    const diagramId = entryRecord.diagramId;
    const originalSpace = entryRecord.originalSpace;
    const path = entryRecord.path;
    const revision = entryRecord.revision;
    const version = entryRecord.version;
    const sourceDigest = entryRecord.sourceDigest;
    if (!isNonEmptyBoundedString(diagramId)) return null;
    if (!isNonEmptyBoundedString(originalSpace)) return null;
    if (!isNonEmptyBoundedString(path)) return null;
    if (!isNormalizedPath(path as string)) return null;
    if (!isNonEmptyBoundedString(revision)) return null;
    if (!isSafeIdentityVersion(version)) return null;
    if (!isDigest(sourceDigest)) return null;
    if (ids.has(diagramId as string) || paths.has(path as string)) return null;
    ids.add(diagramId as string);
    paths.add(path as string);
    entries.push({
      diagramId: diagramId as string,
      originalSpace: originalSpace as string,
      path: path as string,
      revision: revision as string,
      version: version as number,
      sourceDigest: sourceDigest as string,
    });
  }
  if (!isContext(context)) return null;
  const ctx = context as CapturedDependencyIdentityContext;
  if (ctx.entryPath !== undefined) {
    if (ctx.entryPath !== record.entryPath) return null;
  }
  if (!entries.every((entry) => entry.originalSpace === ctx.space)) return null;
  const entryPath = record.entryPath as string;
  const rootEntry = entries.find((entry) => entry.path === entryPath);
  if (!rootEntry) return null;
  if (rootEntry.diagramId !== ctx.diagramId) return null;
  if (rootEntry.revision !== ctx.revision) return null;
  return {
    version: CAPTURED_DEPENDENCY_IDENTITY_VERSION,
    persisted: true,
    entryPath,
    entries,
  };
}

export function readCapturedDependencyIdentity(value: unknown, context?: unknown): CapturedDependencyIdentity | null {
  return parseCapturedDependencyIdentity(value, context);
}
