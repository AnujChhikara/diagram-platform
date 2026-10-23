import { RENDERER_VERSION } from "@dg/core/portable";
import type { Env } from "./env.ts";
import { sha256 } from "./crypto.ts";

/** A dependency/model edit or rename invalidates cached views in the workspace too. */
export async function workspaceStamp(env: Env, space: string): Promise<string> {
  const {results} = await env.DB.prepare("SELECT id, name, version, source_key, updated_at FROM diagrams WHERE space = ? ORDER BY name").bind(space).all();
  return sha256(JSON.stringify([RENDERER_VERSION, results]));
}
