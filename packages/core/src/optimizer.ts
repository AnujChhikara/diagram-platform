import { parse } from "@dg/dsl";
import { KINDS, type Direction, type PaletteSpec, type Step } from "@dg/model";
import type { Scene } from "@dg/layout";
import { layout } from "./draw.ts";
import { qualityReport, type QualityCategory, type QualityReport, type QualityTarget } from "./quality.ts";
import { isFormatSupported, type ExportSettings } from "./presets.ts";
import { smallestTextPoints } from "./text-metrics.ts";
import type { Compiled } from "./workspace.ts";

export const MAX_OPTIMIZER_NODES = 500;
export const MAX_OPTIMIZER_SCENE_ITEMS = 5_000;
export const MAX_OPTIMIZER_RELATIONS = 500;

export class LayoutOptimizationLimitError extends Error {
  readonly code: "node-limit" | "relation-limit" | "scene-item-limit";
  readonly limit: number;

  constructor(code: LayoutOptimizationLimitError["code"], message: string, limit: number) {
    super(message);
    this.name = "LayoutOptimizationLimitError";
    this.code = code;
    this.limit = limit;
  }
}

/** Optional caller-selected bounds. Each value may only tighten the MAX_OPTIMIZER_* hard bounds. */
export type LayoutOptimizationLimits = {
  nodes?: number | undefined;
  relations?: number | undefined;
  sceneItems?: number | undefined;
};

export type LayoutOptimizationOptions = {
  limits?: LayoutOptimizationLimits | undefined;
};

type EffectiveLimits = { nodes: number; relations: number; sceneItems: number };

const HARD_LIMITS: EffectiveLimits = {
  nodes: MAX_OPTIMIZER_NODES,
  relations: MAX_OPTIMIZER_RELATIONS,
  sceneItems: MAX_OPTIMIZER_SCENE_ITEMS,
};

function plainRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function effectiveLimits(options: LayoutOptimizationOptions | undefined): EffectiveLimits {
  if (options !== undefined) {
    for (const key of Object.keys(plainRecord(options, "optimizer options"))) {
      if (key !== "limits") throw new Error(`unknown optimizer option "${key}"; use limits`);
    }
  }
  const requested = options === undefined || options.limits === undefined ? {} : plainRecord(options.limits, "limits");
  for (const key of Object.keys(requested)) {
    if (!Object.hasOwn(HARD_LIMITS, key)) throw new Error(`unknown optimizer limit "${key}"; use nodes, relations or sceneItems`);
  }
  const limits = { ...HARD_LIMITS };
  for (const key of Object.keys(HARD_LIMITS) as (keyof EffectiveLimits)[]) {
    const value = requested[key];
    if (value === undefined) continue;
    const hard = HARD_LIMITS[key];
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > hard) {
      throw new Error(`limits.${key} must be an integer from 1 to ${hard} (received ${String(value)})`);
    }
    limits[key] = value;
  }
  return limits;
}

export type PlacementQuality = {
  quality: QualityReport;
  scene: { width: number; height: number; itemCount: number };
  content: { width: number; height?: number };
  smallestTextPoints?: number;
  severeErrors: number;
  collisionOrClippingErrors: number;
  warnings: number;
  info: number;
};

export type LayoutCandidate = {
  direction: Direction | null;
  status: "evaluated" | "skipped";
  eligible: boolean;
  placement?: PlacementQuality;
  reason?: string;
};

export type LayoutOptimizationResult = {
  presetId: string;
  chosenDirection: Direction | null;
  changed: boolean;
  before: PlacementQuality;
  after: PlacementQuality;
  candidates: LayoutCandidate[];
  recommendations: string[];
};

type ContentBox = { width: number; height?: number };

function finitePositive(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

function validateSettings(settings: ExportSettings): void {
  if (!settings || typeof settings !== "object" || !settings.preset || typeof settings.preset.id !== "string") {
    throw new Error("a valid destination preset is required");
  }
  const { preset } = settings;
  if (typeof preset.name !== "string" || typeof preset.destination !== "string" || !Array.isArray(preset.formats)) {
    throw new Error("preset name, destination and supported formats must be valid");
  }
  if (!isFormatSupported(preset, settings.format)) throw new Error(`format ${String(settings.format)} is not supported by preset ${preset.name}`);
  if (preset.width !== undefined && !finitePositive(preset.width)) throw new Error("preset width must be finite and positive");
  if (preset.height !== undefined && !finitePositive(preset.height)) throw new Error("preset height must be finite and positive");
  if (!finitePositive(preset.density) || !finitePositive(preset.minTextSize)) throw new Error("preset density and minimum text size must be finite and positive");
  if (typeof settings.scale === "number" && !finitePositive(settings.scale)) throw new Error("export scale must be finite and positive");
  if (settings.scale !== "fit" && typeof settings.scale !== "number") throw new Error("export scale must be a positive number or fit");
  if (settings.targetWidth !== undefined && !finitePositive(settings.targetWidth)) throw new Error("target width must be finite and positive");
  if (settings.targetHeight !== undefined && !finitePositive(settings.targetHeight)) throw new Error("target height must be finite and positive");
  const presetMargins = [preset.margins?.top, preset.margins?.right, preset.margins?.bottom, preset.margins?.left];
  if (!presetMargins.every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0)) {
    throw new Error("preset margins must be finite and non-negative");
  }
  const marginValues = [settings.margins?.top, settings.margins?.right, settings.margins?.bottom, settings.margins?.left];
  if (!marginValues.every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0)) {
    throw new Error("export margins must be finite and non-negative");
  }
}

function contentBox(scene: Scene, settings: ExportSettings): ContentBox {
  const { margins, preset } = settings;
  if (preset.id === "raw") return { width: scene.width, height: scene.height };

  // Match planPresetExport: preset dimensions are metadata/defaults, not placement
  // inputs. Only resolved target dimensions constrain the actual export.
  const width = settings.targetWidth === undefined
    ? scene.width
    : settings.targetWidth - margins.left - margins.right;
  const height = settings.targetHeight === undefined
    ? undefined
    : settings.targetHeight - margins.top - margins.bottom;
  if (!finitePositive(width) || (height !== undefined && !finitePositive(height))) {
    throw new Error("preset margins leave no positive usable content dimensions");
  }
  return { width, ...(height === undefined ? {} : { height }) };
}

function qualityTarget(settings: ExportSettings): QualityTarget {
  const { id, destination } = settings.preset;
  if (id === "raw") return "raw";
  if (/docs/i.test(destination)) return "docs";
  if (/slide/i.test(destination)) return "slides";
  if (/print/i.test(destination)) return id.startsWith("a4") ? "a4" : "letter";
  if (/confluence/i.test(destination)) return "confluence";
  if (/notion/i.test(destination)) return "notion";
  if (/github/i.test(destination)) return "github";
  return "docs";
}

function makePlacement(scene: Scene, settings: ExportSettings, colors?: PaletteSpec): PlacementQuality {
  const content = contentBox(scene, settings);
  // An unbounded exact box must not fall back to the qualityReport target height.
  // The scene's own height is a neutral limit: it never upscales or triggers page-fitting.
  const quality = qualityReport(scene, colors, {
    target: qualityTarget(settings),
    targetWidth: content.width,
    targetHeight: content.height ?? scene.height,
    minFont: Math.max(7, settings.preset.minTextSize),
  });
  if (content.height === undefined) {
    quality.target = { name: quality.target.name, width: quality.target.width };
  }
  const errors = quality.findings.filter((finding) => finding.severity === "error");
  const smallest = smallestTextPoints(scene, content);
  return {
    quality,
    scene: { width: scene.width, height: scene.height, itemCount: scene.items.length },
    content,
    ...(smallest === undefined ? {} : { smallestTextPoints: smallest }),
    severeErrors: errors.length,
    collisionOrClippingErrors: errors.filter((finding) => finding.category === "collision" || finding.category === "clipped-label").length,
    warnings: quality.summary.warnings,
    info: quality.summary.info,
  };
}

function messageCount(steps: readonly Step[] | undefined): number {
  let count = 0;
  for (const step of steps ?? []) {
    if (step.kind === "message") count += 1;
    else if (step.kind === "fragment") for (const branch of step.branches) count += messageCount(branch.steps);
  }
  return count;
}

// Graph edges mirror the node guard: entry edges plus edges from reachable imports.
// Sequence messages count only the entry steps, because imported steps are not laid out.
function explicitRelationCount(compiled: Compiled): number {
  return compiled.doc.edges.length + compiled.used.edges.length + messageCount(compiled.doc.steps);
}

function hasReachablePinsOrRanks(compiled: Compiled): boolean {
  // Imported source constraints are inspected as well as the entry document. They
  // are not merged into Compiled.doc, but must still prevent unsafe turn attempts.
  for (const source of Object.values(compiled.sources)) {
    const doc = parse(source).doc;
    if (Object.keys(doc.layout?.pins ?? {}).length > 0 || (doc.layout?.ranks.length ?? 0) > 0) return true;
  }
  return false;
}

function effectiveDirection(compiled: Compiled): Direction | null {
  if (KINDS[compiled.doc.kind].layout !== "layered") return null;
  return compiled.doc.view?.direction ?? KINDS[compiled.doc.kind].direction ?? "right";
}

function withDirection(compiled: Compiled, direction: Direction): Compiled {
  return {
    ...compiled,
    doc: { ...compiled.doc, view: { ...compiled.doc.view, direction } },
  };
}

function directionCandidate(compiled: Compiled, direction: Direction): Compiled {
  return direction === effectiveDirection(compiled) ? compiled : withDirection(compiled, direction);
}

function bestBefore(a: PlacementQuality, b: PlacementQuality): boolean {
  if (a.severeErrors !== b.severeErrors) return a.severeErrors < b.severeErrors;
  if (a.collisionOrClippingErrors !== b.collisionOrClippingErrors) return a.collisionOrClippingErrors < b.collisionOrClippingErrors;

  const aFontFinding = a.quality.findings.find((finding) => finding.category === "font-size");
  const bFontFinding = b.quality.findings.find((finding) => finding.category === "font-size");
  const fontBand = (finding: typeof aFontFinding) => finding === undefined ? 2 : finding.severity === "error" ? 0 : 1;
  const aBand = fontBand(aFontFinding);
  const bBand = fontBand(bFontFinding);
  if (aBand !== bBand) return aBand > bBand;

  // A half-point placement improvement is a meaningful readability difference;
  // smaller fluctuations do not dislodge the original layout by themselves.
  if (a.smallestTextPoints !== undefined && b.smallestTextPoints !== undefined) {
    const aHalfPoints = Math.floor(a.smallestTextPoints * 2);
    const bHalfPoints = Math.floor(b.smallestTextPoints * 2);
    if (aHalfPoints !== bHalfPoints) return aHalfPoints > bHalfPoints;
  }
  if (a.warnings !== b.warnings) return a.warnings < b.warnings;
  if (a.info !== b.info) return a.info < b.info;
  return false;
}

function unresolvedRecommendations(placement: PlacementQuality): string[] {
  const findings = placement.quality.findings.filter((finding) => finding.severity === "error" || finding.severity === "warning");
  return [...new Set(findings.map((finding) => `${finding.category}: ${finding.suggestion}`))];
}

function hasNoSeverityRegression(candidate: PlacementQuality, baseline: PlacementQuality): boolean {
  if (candidate.severeErrors > baseline.severeErrors || candidate.collisionOrClippingErrors > baseline.collisionOrClippingErrors) return false;
  const categories: QualityCategory[] = ["collision", "clipped-label", "crossing", "whitespace", "font-size", "density", "contrast", "aspect-ratio", "page-fitting"];
  return categories.every((category) => {
    const count = (placement: PlacementQuality) => placement.quality.findings.filter((finding) => finding.category === category && finding.severity === "error").length;
    return count(candidate) <= count(baseline);
  });
}

/**
 * Explicitly evaluate the existing layout and its eligible opposite direction
 * against the exact destination content box. This is deterministic, bounded and
 * non-mutating: it returns a report, never writes source or changes render defaults.
 */
export async function optimizeLayout(compiled: Compiled, settings: ExportSettings, options?: LayoutOptimizationOptions): Promise<LayoutOptimizationResult> {
  const limits = effectiveLimits(options);
  if (!compiled.ok) {
    const errors = compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
    const detail = errors.map((diagnostic) => diagnostic.message).filter(Boolean).join("; ");
    throw new Error(`cannot optimize a compiled diagram with errors${detail ? `: ${detail}` : ""}`);
  }
  validateSettings(settings);
  const declaredNodes = compiled.doc.nodes.length + compiled.used.nodes.length;
  if (declaredNodes > limits.nodes) {
    throw new LayoutOptimizationLimitError("node-limit", `layout optimization is limited to ${limits.nodes} declared nodes across reachable models (received ${declaredNodes})`, limits.nodes);
  }
  const relations = explicitRelationCount(compiled);
  if (relations > limits.relations) {
    throw new LayoutOptimizationLimitError("relation-limit", `layout optimization is limited to ${limits.relations} explicit relations (graph edges across reachable models plus entry sequence messages) (received ${relations})`, limits.relations);
  }

  const engine = KINDS[compiled.doc.kind].layout;
  const baselineDirection = effectiveDirection(compiled);
  const baselineScene = await layout(compiled);
  if (!finitePositive(baselineScene.width) || !finitePositive(baselineScene.height)) throw new Error("baseline layout dimensions must be finite and positive");
  if (baselineScene.items.length > limits.sceneItems) {
    throw new LayoutOptimizationLimitError("scene-item-limit", `layout optimization is limited to ${limits.sceneItems} scene items (received ${baselineScene.items.length})`, limits.sceneItems);
  }
  const before = makePlacement(baselineScene, settings, compiled.doc.colors);
  const candidates: LayoutCandidate[] = [{ direction: baselineDirection, status: "evaluated", eligible: true, placement: before }];
  const recommendations: string[] = [];
  let after = before;
  let chosenDirection = baselineDirection;

  if (engine !== "layered") {
    recommendations.push(`${compiled.doc.kind} uses the specialized ${engine} layout and cannot be turned safely; split the diagram into focused views or choose a larger placement.`);
  } else if (hasReachablePinsOrRanks(compiled)) {
    recommendations.push("Direction alternatives were not evaluated because explicit pins or ranks exist in a reachable source; review those constraints before optimizing, or split into focused views.");
  } else {
    const alternate: Direction = baselineDirection === "down" ? "right" : "down";
    const candidateCompiled = directionCandidate(compiled, alternate);
    const scene = await layout(candidateCompiled);
    if (!finitePositive(scene.width) || !finitePositive(scene.height)) throw new Error(`the ${alternate} candidate layout dimensions must be finite and positive`);
    if (scene.items.length > limits.sceneItems) {
      candidates.push({
        direction: alternate,
        status: "skipped",
        eligible: false,
        reason: `candidate exceeds the ${limits.sceneItems}-item scene bound (${scene.items.length} items)`,
      });
      recommendations.push(`The ${alternate} direction exceeds the ${limits.sceneItems}-item scene bound; keep the original layout or simplify/split the diagram.`);
    } else {
      const placement = makePlacement(scene, settings, compiled.doc.colors);
      const safe = hasNoSeverityRegression(placement, before);
      candidates.push({
        direction: alternate,
        status: "evaluated",
        eligible: safe,
        placement,
        ...(!safe ? { reason: "candidate increases one or more severe finding categories, including collision/clipping" } : {}),
      });
      if (!safe) recommendations.push(`The ${alternate} direction was rejected because it increases severe findings; keep the original direction and resolve the reported collisions, clipping or other errors first.`);
      if (safe && bestBefore(placement, after)) {
        after = placement;
        chosenDirection = alternate;
      }
    }
  }

  if (after === before) {
    recommendations.push(...unresolvedRecommendations(before));
    if (recommendations.length === 0 && engine === "layered") recommendations.push("No eligible direction produced a meaningful placement-quality improvement; keep the current layout.");
  } else {
    recommendations.push(...unresolvedRecommendations(after));
    if (after.warnings > before.warnings && after.smallestTextPoints !== undefined && before.smallestTextPoints !== undefined) {
      recommendations.push(`The selected ${chosenDirection} layout improves smallest placed text from ${before.smallestTextPoints} pt to ${after.smallestTextPoints} pt but adds ${after.warnings - before.warnings} placement warning(s); review those tradeoffs.`);
    }
  }

  return {
    presetId: settings.preset.id,
    chosenDirection,
    changed: chosenDirection !== baselineDirection,
    before,
    after,
    candidates,
    recommendations: [...new Set(recommendations)],
  };
}
