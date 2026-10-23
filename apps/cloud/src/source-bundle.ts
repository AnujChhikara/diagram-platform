import { compile, normalisePath, type Files } from "@dg/core/portable";
import { readCurrent, sourceRevision, type DiagramRow } from "./diagrams.ts";
import { HttpError } from "./http.ts";
import type { Env } from "./env.ts";

/** Read one consistent metadata snapshot, then only its reachable sources. */
export async function dependencyFiles(env: Env, row: DiagramRow, overrides: Files = {}): Promise<Record<string,string>> {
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
   const source = overrides[name] ?? await readCurrent(env, stored!);
   bytes += new TextEncoder().encode(source).length;
   if (bytes > 4 * 1024 * 1024) throw new HttpError(413, 'The diagram and its dependencies exceed the 4 MiB render budget.');
   files[name] = source;
   for (const use of compile({ [name]: source }, name).doc.uses) await visit(normalisePath(use, name));
 }
 await visit(row.name);
 return files;
}
