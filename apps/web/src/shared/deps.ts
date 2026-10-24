import type { Files } from "./api.ts";
import type { Diagnostic } from "@dg/dsl";

export type ExportSourceBundle = {
  files: Files;
  entry: string;
  diagnostics: readonly Diagnostic[];
  valid: boolean;
};

/**
 * Parse once against the workspace and keep only the entry plus its actual
 * reachable imports. The DSL resolver handles paths and reports missing
 * imports without sending unrelated workspace files to the API.
 */
export async function exportSourceBundle(files: Files, entry: string): Promise<ExportSourceBundle> {
  // Keep the DSL parser out of the editor's initial bundle; this feature loads
  // it only when the user opens the preset export flow.
  const { parse } = await import("@dg/dsl");
  const sources: Files = {};
  const loading = new Set<string>();
  const load = (path: string, from: string): ReturnType<typeof parse>["doc"] | undefined => {
    const name = resolve(from, path);
    if (!name || loading.has(name)) return undefined;
    const source = files[name];
    if (source === undefined) return undefined;
    loading.add(name);
    sources[name] = source;
    const loaded = parse(source, { resolve: (inner) => load(inner, name) }).doc;
    loading.delete(name);
    return loaded;
  };
  const normalizedEntry = resolve("", entry) ?? entry;
  const source = files[normalizedEntry] ?? "";
  sources[normalizedEntry] = source;
  const parsed = parse(source, { resolve: (path) => load(path, normalizedEntry) });
  const valid = !parsed.diagnostics.some((diagnostic) => diagnostic.severity === "error");
  return Object.freeze({
    files: Object.freeze({ ...sources }),
    entry: normalizedEntry,
    diagnostics: Object.freeze([...parsed.diagnostics]),
    valid,
  });
}

const USE_LINE = /^\s*use\s+([^\s#]+)/;

function folderOf(name: string): string {
  return name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "";
}

function resolve(from: string, target: string): string | undefined {
  const base = folderOf(from);
  const parts = base ? base.split("/") : [];
  for (const part of target.split("/")) {
    if (part === "." || part === "") continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  const name = parts.join("/");
  return name === "" ? undefined : name;
}

/**
 * The files a diagram depends on: every file it `use`s, and the files those
 * use in turn. Handing these to the editor keeps a diagram whole when it is
 * opened from somewhere else.
 */
export function usedFiles(files: Files, entry: string): string[] {
  const found = new Set<string>();
  const seen = new Set<string>([entry]);
  const queue = [entry];
  while (queue.length > 0) {
    const current = queue.pop()!;
    const source = files[current];
    if (source === undefined) continue;
    for (const line of source.split("\n")) {
      const match = USE_LINE.exec(line);
      if (!match) continue;
      const target = resolve(current, match[1]!);
      if (!target || seen.has(target)) continue;
      seen.add(target);
      found.add(target);
      queue.push(target);
    }
  }
  return [...found];
}

/** The extra files to hand to the editor, with their text. */
export function dependencies(files: Files, entry: string): Record<string, string> {
  const extra: Record<string, string> = {};
  for (const name of usedFiles(files, entry)) {
    const source = files[name];
    if (source !== undefined) extra[name] = source;
  }
  return extra;
}

/** New cloud accounts start with one complete example, leaving daily allowance for their own work. */
export function starterFiles(files:Files):Files {
 const entry=files['place-order.dg']!==undefined?'place-order.dg':Object.keys(files)[0];
 if(!entry)return {};
 return {[entry]:files[entry]!,...dependencies(files,entry)};
}
