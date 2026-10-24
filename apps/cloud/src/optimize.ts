import { z } from "zod";
import { dependencyDigest, findPreset } from "@dg/core/portable";
import { MAX_OPTIMIZE_SOURCE_BYTES, OptimizeLimitError, optimizeFiles, type OptimizeOutcome } from "@dg/api";
import { access, RevisionConflictError, sourceRevision } from "./diagrams.ts";
import { requireLayoutOptimizer } from "./features.ts";
import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";
import { workspaceStamp } from "./render-cache.ts";
import { dependencyFiles, type SourceLimit } from "./source-bundle.ts";

const optimizeSchema = z.object({
  expectedRevision: z.string().min(1).max(200),
  preset: z.string().max(80).default("google-docs"),
}).strict();

const OPTIMIZE_SOURCE_LIMIT: SourceLimit = { bytes: MAX_OPTIMIZE_SOURCE_BYTES, message: "The diagram and its dependencies exceed the 256 KB optimizer budget." };

export type SavedOptimizeOutcome = OptimizeOutcome & { baseRevision: string; version: number; dependencyDigest?: string };

/**
 * Read-only proposal for a saved diagram and its reachable dependencies. Nothing is saved, versioned or captured.
 * The source ACL is checked before `readBody` runs, so outsiders never get a body parsed.
 */
export async function optimizeSaved(env: Env, user: User, id: string, readBody: () => unknown): Promise<SavedOptimizeOutcome> {
  requireLayoutOptimizer(env);
  const row = await access(env, user, id, "read");
  const parsed = optimizeSchema.safeParse(await readBody());
  if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
  const { expectedRevision, preset } = parsed.data;
  if (expectedRevision !== sourceRevision(row)) throw new RevisionConflictError(sourceRevision(row), row.version, undefined);
  const destination = findPreset(preset);
  if (!destination) throw new HttpError(400, "Unknown destination preset.");
  const stamp = await workspaceStamp(env, row.space);
  const files = await dependencyFiles(env, row, {}, OPTIMIZE_SOURCE_LIMIT);
  if (files[row.name] === undefined) throw new HttpError(404, "Diagram not found.");
  let outcome: OptimizeOutcome;
  try {
    outcome = await optimizeFiles(files, row.name, destination);
  } catch (error) {
    if (error instanceof OptimizeLimitError) throw new HttpError(error.status, error.message);
    throw error;
  }
  if (stamp !== await workspaceStamp(env, row.space)) throw new HttpError(409, "The workspace changed while optimizing; reload and retry.");
  const digest = await dependencyDigest(files, row.name);
  return { ...outcome, baseRevision: sourceRevision(row), version: row.version, ...(digest === undefined ? {} : { dependencyDigest: digest }) };
}
