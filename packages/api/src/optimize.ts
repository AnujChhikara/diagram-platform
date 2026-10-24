import {
  compile,
  findPreset,
  LayoutOptimizationLimitError,
  optimizeLayout,
  resolvePreset,
  type ExportPreset,
  type Files,
  type LayoutOptimizationResult,
  type PlacementQuality,
} from "@dg/core/portable";
import type { Diagnostic } from "@dg/dsl";
import { BadRequest, readRenderRequest } from "./index.ts";

/**
 * Hosted layout-optimizer budgets. Callers cannot raise them; core hard bounds stay higher. The relation
 * bound is provisional: a Worker CPU and memory profile at these values is a pre-deployment gate.
 */
export const OPTIMIZE_LIMITS = { nodes: 100, relations: 120, sceneItems: 1500 } as const;
/** Record fields (class members, ER/table columns) across the entry and reachable imports. Core does not count these. */
export const MAX_OPTIMIZE_RECORD_FIELDS = 500;
export const MAX_OPTIMIZE_BODY_BYTES = 256 * 1024;
export const MAX_OPTIMIZE_SOURCE_BYTES = 256 * 1024;
const DEFAULT_PRESET = "google-docs";
const ALLOWED_FIELDS = new Set(["files", "entry", "preset"]);

export class OptimizeLimitError extends Error {
  readonly status = 413;
}

export type OptimizeRequest = { files: Files; entry: string; preset: ExportPreset };

export type OptimizeQualitySummary = {
  qualityOk: boolean;
  severeErrors: number;
  collisionOrClippingErrors: number;
  warnings: number;
};

export type OptimizeReport = {
  applied: false;
  saved: false;
  /** "proposal" means an eligible alternate direction improves the placement; it is never applied here. */
  outcome: "proposal" | "no-proposal";
  preset: Pick<ExportPreset, "id" | "name" | "destination">;
  currentSource: OptimizeQualitySummary;
  proposal: { available: boolean; direction: LayoutOptimizationResult["chosenDirection"]; after: OptimizeQualitySummary };
  optimization: LayoutOptimizationResult;
};

/**
 * `ok` means the source compiled and a report was produced. It does not mean the layout passes quality:
 * read `currentSource.qualityOk` for the current source, and `proposal.after` for the candidate.
 */
export type OptimizeOutcome =
  | { ok: false; applied: false; saved: false; compiled: false; diagnostics: Diagnostic[] }
  | ({ ok: true; compiled: true; diagnostics: Diagnostic[] } & OptimizeReport);

function summary(placement: PlacementQuality): OptimizeQualitySummary {
  return {
    qualityOk: placement.quality.ok,
    severeErrors: placement.severeErrors,
    collisionOrClippingErrors: placement.collisionOrClippingErrors,
    warnings: placement.warnings,
  };
}

/** Parse a bounded optimize request. The layout budget is server-owned, so a `limits` field is rejected. */
export function readOptimizeRequest(body: unknown): OptimizeRequest {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new BadRequest("expected a JSON object");
  for (const key of Object.keys(body)) {
    if (!ALLOWED_FIELDS.has(key)) throw new BadRequest(`unknown field ${key}`);
  }
  const request = readRenderRequest(body);
  const { preset = DEFAULT_PRESET } = body as Record<string, unknown>;
  if (typeof preset !== "string") throw new BadRequest("preset must be a known preset id");
  const destination = findPreset(preset);
  if (!destination) throw new BadRequest("unknown preset");
  return { files: request.files, entry: request.entry, preset: destination };
}

/**
 * Optimize exactly the files given, never writing them. Compilation errors return diagnostics; the
 * layout budget is enforced by core and surfaces as OptimizeLimitError (HTTP 413).
 */
export async function optimizeFiles(files: Files, entry: string, preset: ExportPreset): Promise<OptimizeOutcome> {
  const compiled = compile(files, entry);
  if (!compiled.ok) return { ok: false, applied: false, saved: false, compiled: false, diagnostics: compiled.diagnostics };
  // Core bounds nodes and relations but not record fields, and checks scene items only after layout.
  const fields = [...compiled.doc.nodes, ...compiled.used.nodes].reduce((total, node) => total + (node.fields?.length ?? 0), 0);
  if (fields > MAX_OPTIMIZE_RECORD_FIELDS) {
    throw new OptimizeLimitError(`layout optimization is limited to ${MAX_OPTIMIZE_RECORD_FIELDS} record fields across reachable models (received ${fields})`);
  }
  let optimization: LayoutOptimizationResult;
  try {
    optimization = await optimizeLayout(compiled, resolvePreset(preset, preset.formats[0]!), { limits: OPTIMIZE_LIMITS });
  } catch (error) {
    if (error instanceof LayoutOptimizationLimitError) throw new OptimizeLimitError(error.message);
    throw error;
  }
  return {
    ok: true,
    compiled: true,
    diagnostics: compiled.diagnostics,
    applied: false,
    saved: false,
    outcome: optimization.changed ? "proposal" : "no-proposal",
    preset: { id: preset.id, name: preset.name, destination: preset.destination },
    currentSource: summary(optimization.before),
    proposal: { available: optimization.changed, direction: optimization.chosenDirection, after: summary(optimization.after) },
    optimization,
  };
}

/** Unsaved-source optimization used by the local API and the cloud draft endpoint. */
export async function optimizeRequest(body: unknown): Promise<OptimizeOutcome> {
  const request = readOptimizeRequest(body);
  return optimizeFiles(request.files, request.entry, request.preset);
}
