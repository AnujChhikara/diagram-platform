import { normalisePath } from "./workspace.ts";

const USE_LINE = /^(\s*use\s+)(\S.*?)(\s*)$/gm;

export function relativePath(from: string, to: string): string {
  const fromDir = from.includes("/") ? from.slice(0, from.lastIndexOf("/")).split("/") : [];
  const target = to.split("/");
  let common = 0;
  while (common < fromDir.length && common < target.length - 1 && fromDir[common] === target[common]) common++;
  const rest = target.slice(common).join("/");
  const up = fromDir.length - common;
  return up === 0 ? `./${rest}` : `${"../".repeat(up)}${rest}`;
}

export type Moved = { files: Record<string, string>; changed: string[] };

export function moveFiles(files: Readonly<Record<string, string>>, moves: ReadonlyMap<string, string>): Moved {
  const result: Record<string, string> = {};
  const changed: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    const newName = moves.get(name) ?? name;
    const updated = text.replace(USE_LINE, (line, keyword: string, path: string, tail: string) => {
      const target = normalisePath(path, name);
      const newTarget = moves.get(target) ?? target;
      if (newName === name && newTarget === target) return line;
      return `${keyword}${relativePath(newName, newTarget)}${tail}`;
    });
    result[newName] = updated;
    if (updated !== text) changed.push(newName);
  }
  return { files: result, changed };
}

export function moveFile(files: Readonly<Record<string, string>>, from: string, to: string): Moved {
  return moveFiles(files, new Map([[from, to]]));
}

export function copyName(name: string, taken: ReadonlySet<string>): string {
  const stem = name.replace(/\.dg$/, "");
  for (let index = 1; ; index++) {
    const candidate = `${stem}-copy${index === 1 ? "" : `-${index}`}.dg`;
    if (!taken.has(candidate)) return candidate;
  }
}
