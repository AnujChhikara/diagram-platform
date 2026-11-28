import { encodeSource } from "@dg/export/source";
import { KINDS, type PaletteSpec } from "@dg/model";
import { layoutBoard, layoutPlot, layoutGit, layoutGantt, layoutGraph, layoutLanes, layoutMindmap, layoutOrgChart, layoutQuadrant, layoutSankey, layoutSequence, layoutTimeline, layoutTreeOutline, layoutVenn, type Scene } from "@dg/layout";
import type { Compiled } from "./workspace.ts";
import { renderSvg, type PaletteOverride, type Theme } from "@dg/render";

export const DOCS_PAGE_WIDTH_PX = 624;
export const DOCS_PIXEL_RATIO = 3;
export const DOCS_MAX_PIXELS = 25_000_000;

export function canTurn(compiled: Compiled): boolean {
  return KINDS[compiled.doc.kind].layout === "layered";
}

/**
 * Returns the effective layout direction for a compiled document:
 * the explicit `direction` from the document's view block, falling back to
 * the kind's default direction. Returns `undefined` for non-layered kinds
 * (those that don't support a direction setting).
 */
export function layoutDirection(compiled: Compiled): "down" | "up" | "right" | "left" | undefined {
  const spec = KINDS[compiled.doc.kind];
  if (spec.layout !== "layered") return undefined;
  const docDir = compiled.doc.view?.direction;
  if (docDir !== undefined) return docDir;
  return spec.direction;
}

export async function layout(compiled: Compiled): Promise<Scene> {
  const { doc, used } = compiled;
  const engine = KINDS[doc.kind].layout;
  if (engine === "board") return layoutBoard(doc);
  if (engine === "plot") return layoutPlot(doc);
  if (engine === "git") return layoutGit(doc);
  if (engine === "sequence") return layoutSequence(doc, { nodes: used.nodes });
  if (engine === "mindmap") return layoutMindmap(doc);
  if (engine === "gantt") return layoutGantt(doc);
  if (engine === "lanes") return layoutLanes(doc);
  if (engine === "timeline") return layoutTimeline(doc);
  if (engine === "hierarchy") return doc.kind === "tree" ? layoutTreeOutline(doc) : layoutOrgChart(doc);
  if (engine === "orgchart") return layoutOrgChart(doc);
  if (engine === "quadrant") return layoutQuadrant(doc);
  if (engine === "sankey") return layoutSankey(doc);
  if (engine === "venn") return layoutVenn(doc);
  return layoutGraph(doc, doc.kind === "deployment" ? {} : { nodes: used.nodes, edges: used.edges });
}

export type SvgOutput = { metadata?: string; background?: boolean; embedFonts?: boolean; palette?: PaletteOverride | undefined };

/** Maps a parsed document's `colors` block to the palette override the renderers take. */
export function paletteOf(colors: PaletteSpec | undefined): PaletteOverride | undefined {
  if (colors === undefined) return undefined;
  return {
    ...colors,
    tones: [colors.tone1, colors.tone2, colors.tone3, colors.tone4, colors.tone5, colors.tone6],
  };
}

export function toSvg(scene: Scene, theme: Theme = "auto", output: SvgOutput = {}): string {
  return renderSvg(scene, { theme, ...output });
}

export function sourcePayload(compiled: Compiled): string {
  return encodeSource({ entry: compiled.entry, files: compiled.sources });
}

export function docsScale(width: number, height: number): number {
  const target = width > DOCS_PAGE_WIDTH_PX ? (DOCS_PAGE_WIDTH_PX * DOCS_PIXEL_RATIO) / width : DOCS_PIXEL_RATIO;
  const cap = Math.sqrt(DOCS_MAX_PIXELS / (width * height));
  return Math.min(target, cap);
}
