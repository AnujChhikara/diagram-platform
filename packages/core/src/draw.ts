import { encodeSource } from "@dg/export/source";
import { KINDS } from "@dg/model";
import { layoutBoard, layoutPlot, layoutGit, layoutGantt, layoutGraph, layoutLanes, layoutMindmap, layoutOrgChart, layoutQuadrant, layoutSankey, layoutSequence, layoutTimeline, layoutVenn, type Scene } from "@dg/layout";
import type { Compiled } from "./workspace.ts";
import { renderSvg, type Theme } from "@dg/render";

export const DOCS_PAGE_WIDTH_PX = 624;
export const DOCS_PIXEL_RATIO = 3;
export const DOCS_MAX_PIXELS = 25_000_000;

export function canTurn(compiled: Compiled): boolean {
  return KINDS[compiled.doc.kind].layout === "layered";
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
  if (engine === "hierarchy") return layoutOrgChart(doc);
  if (engine === "orgchart") return layoutOrgChart(doc);
  if (engine === "quadrant") return layoutQuadrant(doc);
  if (engine === "sankey") return layoutSankey(doc);
  if (engine === "venn") return layoutVenn(doc);
  return layoutGraph(doc, doc.kind === "deployment" ? {} : { nodes: used.nodes, edges: used.edges });
}

export type SvgOutput = { metadata?: string; background?: boolean; embedFonts?: boolean };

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
