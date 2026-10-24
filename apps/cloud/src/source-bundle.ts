import { compile, normalisePath, type Files } from "@dg/core/portable";
import { currentObject, sourceRevision, type DiagramRow } from "./diagrams.ts";
import { HttpError } from "./http.ts";
import type { Env } from "./env.ts";

export type SourceLimit = { bytes: number; message: string };
export const RENDER_SOURCE_LIMIT: SourceLimit = { bytes: 4 * 1024 * 1024, message: 'The diagram and its dependencies exceed the 4 MiB render budget.' };

/**
 * Read one consistent metadata snapshot, then only its reachable sources. Each stored body is checked against
 * the remaining aggregate budget by size metadata before it is read, so an oversized dependency is never loaded.
 */
export async function dependencyFiles(env: Env, row: DiagramRow, overrides: Files = {}, limit: SourceLimit = RENDER_SOURCE_LIMIT): Promise<Record<string,string>> {
 const { results } = await env.DB.prepare('SELECT * FROM diagrams WHERE space = ? ORDER BY name').bind(row.space).all<DiagramRow>();
 const rows = new Map(results.map((file) => [file.name, file]));
 if (rows.has(row.name) && sourceRevision(rows.get(row.name)!) !== sourceRevision(row)) throw new HttpError(409, 'The diagram changed; reload before previewing.');
 const files: Record<string,string> = {};
 const loading = new Set<string>();
 let bytes = 0;
 async function visit(name: string): Promise<void> {
   if (loading.has(name)) return;
   loading.add(name);
   const stored = rows.get(name);
   if (overrides[name] === undefined && !stored) return;
   if (Object.keys(files).length >= 64) throw new HttpError(413, 'A render can use at most 64 files. Split this view into smaller views.');
   let source = overrides[name];
   if (source === undefined) {
     const object = await currentObject(env, stored!);
     if (object.size > limit.bytes - bytes) throw new HttpError(413, limit.message);
     source = await object.text();
   }
   bytes += new TextEncoder().encode(source).length;
   if (bytes > limit.bytes) throw new HttpError(413, limit.message);
   files[name] = source;
   for (const use of compile({ [name]: source }, name).doc.uses) await visit(normalisePath(use, name));
 }
 await visit(row.name);
 return files;
}
