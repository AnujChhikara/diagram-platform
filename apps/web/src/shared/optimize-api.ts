import { provideFonts, type FontWeight } from "@dg/fonts";
import interRegularUrl from "../../../../packages/fonts/files/Inter-Regular.ttf?url";
import interSemiboldUrl from "../../../../packages/fonts/files/Inter-SemiBold.ttf?url";

/** Typed local optimizer report. The proposal is never applied or saved by these calls. */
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

const BROWSER_FONT_URLS: Record<FontWeight, string> = {
  regular: interRegularUrl,
  semibold: interSemiboldUrl,
};

let browserFonts: Promise<void> | undefined;

function canReadNodeFonts(): boolean {
  return typeof (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process?.getBuiltinModule === "function";
}

function provisionBrowserFonts(): Promise<void> {
  if (typeof window === "undefined" || canReadNodeFonts()) return Promise.resolve();
  browserFonts ??= Promise.all(
    (Object.keys(BROWSER_FONT_URLS) as FontWeight[]).map(async (weight) => {
      const response = await fetch(BROWSER_FONT_URLS[weight]);
      if (!response.ok) throw new Error(`font asset unavailable (${response.status})`);
      return [weight, await response.arrayBuffer()] as const;
    }),
  ).then((entries) => {
    provideFonts(Object.fromEntries(entries) as Record<FontWeight, ArrayBuffer>);
  }).catch((error: unknown) => {
    browserFonts = undefined;
    throw error;
  });
  return browserFonts;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("The operation was aborted", "AbortError");
}

/** Local, in-browser layout optimization via `@dg/api`. Never sends requests or writes files. */
export async function optimizeLocal(files: Record<string, string>, entry: string, preset = "google-docs", signal?: AbortSignal): Promise<OptimizeResult> {
  throwIfAborted(signal);
  const [{ optimizeRequest }] = await Promise.all([
    import("@dg/api"),
    provisionBrowserFonts(),
  ]);
  throwIfAborted(signal);
  const result = await optimizeRequest({ files, entry, preset });
  throwIfAborted(signal);
  return result;
}

/** Compatibility alias for callers using the unpersisted draft optimizer name. */
export const optimizeDraft = optimizeLocal;
