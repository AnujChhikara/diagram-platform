import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { sourceFromModel } from "./model-io.ts";
import { normalisePath, type Files } from "./workspace.ts";

export const INLINE_ENTRY = "diagram.dg";

const USE_LINE = /^\s*use\s+(\S+)\s*$/gm;
const MAX_FILES = 64;

export type DiagramInput = {
  source?: string | undefined;
  model?: unknown;
  path?: string | undefined;
  files?: Record<string, string> | undefined;
  baseDir?: string | undefined;
};

export type Workspace = { files: Files; entry: string; diskPath?: string };

export class InputError extends Error {}

export function readWorkspace(input: DiagramInput): Workspace {
  const given = [input.source, input.model, input.path].filter((value) => value !== undefined).length;
  if (given !== 1) throw new InputError("pass exactly one of source (diagram text), model (JSON model) or path (a .dg file)");
  const files: Record<string, string> = { ...(input.files ?? {}) };
  let entry = INLINE_ENTRY;
  let baseDir = resolve(input.baseDir ?? process.cwd());
  let diskPath: string | undefined;
  if (input.path !== undefined) {
    diskPath = resolve(baseDir, input.path);
    if (!existsSync(diskPath)) throw new InputError(`no file at ${diskPath}`);
    baseDir = dirname(diskPath);
    entry = basename(diskPath);
    files[entry] = readFileSync(diskPath, "utf8");
  } else {
    files[entry] = input.model !== undefined ? sourceFromModel(input.model) : input.source!;
  }
  const pending = [entry];
  while (pending.length > 0 && Object.keys(files).length <= MAX_FILES) {
    const name = pending.pop()!;
    for (const match of (files[name] ?? "").matchAll(USE_LINE)) {
      const used = normalisePath(match[1]!, name);
      if (files[used] !== undefined) continue;
      const onDisk = resolve(baseDir, used);
      if (!existsSync(onDisk)) continue;
      files[used] = readFileSync(onDisk, "utf8");
      pending.push(used);
    }
  }
  return diskPath === undefined ? { files, entry } : { files, entry, diskPath };
}
