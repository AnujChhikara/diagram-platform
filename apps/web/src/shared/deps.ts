import type { Files } from "./api.ts";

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
