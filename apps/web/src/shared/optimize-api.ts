import { CloudError } from "./cloud.ts";

/** Mirrors the server's typed optimizer report. The proposal is never applied or saved by these calls. */
export type OptimizeQuality = { qualityOk: boolean; severeErrors: number; collisionOrClippingErrors: number; warnings: number };
export type OptimizeDirection = "right" | "down";
/** The resolved content box measured by the optimizer, in CSS px. */
export type OptimizeContentBox = { width: number; height?: number };
/** Placement-quality details needed by the advisory UI. Only these fields are read; no source is returned. */
export type OptimizePlacement = {
  content: OptimizeContentBox;
  smallestTextPoints?: number;
  severeErrors: number;
  collisionOrClippingErrors: number;
  warnings: number;
  info: number;
};
/** `ok` means compiled only. Judge the current source by `currentSource.qualityOk`, never by `ok`. */
export type OptimizeProposal = {
  ok: true;
  compiled: true;
  applied: false;
  saved: false;
  outcome: "proposal" | "no-proposal";
  preset: { id: string; name: string; destination: string };
  currentSource: OptimizeQuality;
  proposal: { available: boolean; direction: OptimizeDirection | null; after: OptimizeQuality };
  optimization: {
    presetId: string;
    chosenDirection: OptimizeDirection | null;
    changed: boolean;
    before: OptimizePlacement;
    after: OptimizePlacement;
    recommendations: string[];
  };
  diagnostics: { severity: string; message: string }[];
};
export type OptimizeCompileFailure = { ok: false; compiled: false; applied: false; saved: false; diagnostics: { severity: string; message: string }[] };
export type OptimizeResult = OptimizeProposal | OptimizeCompileFailure;
export type SavedOptimizeResult = OptimizeResult & { baseRevision: string; version: number; dependencyDigest?: string };

/** A 200 proposal or a 422 compile failure is data; anything else is a thrown CloudError. */
async function optimizeCall<T extends { ok: boolean }>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
    signal,
  });
  const parsed = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (response.status === 200 || response.status === 422) return parsed as T;
  throw new CloudError(response.status, parsed.error ?? `request failed (${response.status})`);
}

/** Unsaved draft snapshot: the posted files are optimized and never stored. */
export function optimizeDraft(files: Record<string, string>, entry: string, preset = "google-docs", signal?: AbortSignal): Promise<OptimizeResult> {
  return optimizeCall<OptimizeResult>("/api/optimize", { files, entry, preset }, signal);
}

/** Saved diagram: pass the revision the caller read so a stale proposal is rejected before any work. */
export function optimizeSavedDiagram(id: string, expectedRevision: string, preset = "google-docs", signal?: AbortSignal): Promise<SavedOptimizeResult> {
  return optimizeCall<SavedOptimizeResult>(`/api/v1/diagrams/${encodeURIComponent(id)}/optimize`, { expectedRevision, preset }, signal);
}
