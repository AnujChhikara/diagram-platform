import { widestLine } from "@dg/fonts";
import type { Document, Edge, Node } from "@dg/model";
import { LINE_HEIGHT_RATIO, finishScene, textBlock, type Scene, type SceneItem } from "./scene.ts";

const NODE_WIDTH = 14;
const NODE_GAP = 18;
const PLOT_HEIGHT = 420;
const MIN_NODE_HEIGHT = 3;
const LABEL_FONT = 13;
const LABEL_GAP = 8;
const COLUMN_GAP_MIN = 150;
const COLUMN_GAP_PAD = 40;
const RELAX_PASSES = 6;
const TONES = 6;
const PREFIX_UNITS = new Set(["$", "€", "£", "¥", "₹"]);

type Stage = { node: Node; value: number; column: number; y: number; height: number; tone: number; inputs: Edge[]; outputs: Edge[] };

export function formatAmount(value: number, unit: string | undefined): string {
  const text = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
  if (unit === undefined) return text;
  return PREFIX_UNITS.has(unit) ? `${unit}${text}` : `${text} ${unit}`;
}

export function sankeyColumns(doc: Document): Map<string, number> {
  const stages = doc.nodes.filter((node) => node.type === "stage");
  const edges = doc.edges.filter((edge) => edge.value !== undefined);
  const depth = new Map(stages.map((node) => [node.id, 0]));
  for (let pass = 0; pass < stages.length; pass++) {
    let changed = false;
    for (const edge of edges) {
      const next = (depth.get(edge.from) ?? 0) + 1;
      if (next > (depth.get(edge.to) ?? 0)) {
        depth.set(edge.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  for (const node of stages) {
    const outputs = edges.filter((edge) => edge.from === node.id);
    if (outputs.length === 0 || edges.some((edge) => edge.to === node.id)) continue;
    depth.set(node.id, Math.max(0, Math.min(...outputs.map((edge) => depth.get(edge.to) ?? 1)) - 1));
  }
  return depth;
}

export function layoutSankey(doc: Document): Scene {
  const unit = doc.meta?.unit;
  const edges = doc.edges.filter((edge) => edge.value !== undefined && edge.from !== edge.to);
  const columnOf = sankeyColumns(doc);
  const stages = new Map<string, Stage>();
  doc.nodes
    .filter((node) => node.type === "stage")
    .forEach((node, index) => {
      const inputs = edges.filter((edge) => edge.to === node.id);
      const outputs = edges.filter((edge) => edge.from === node.id);
      const value = Math.max(total(inputs), total(outputs));
      stages.set(node.id, { node, value, column: columnOf.get(node.id) ?? 0, y: 0, height: 0, tone: index % TONES, inputs, outputs });
    });
  const columnCount = Math.max(0, ...[...stages.values()].map((stage) => stage.column)) + 1;
  const columns: Stage[][] = Array.from({ length: columnCount }, () => []);
  for (const stage of stages.values()) columns[stage.column]!.push(stage);
  const scale = Math.min(
    ...columns
      .filter((column) => column.length > 0)
      .map((column) => (PLOT_HEIGHT - NODE_GAP * (column.length - 1)) / Math.max(total(column), Number.EPSILON)),
  );
  for (const stage of stages.values()) stage.height = Math.max(MIN_NODE_HEIGHT, stage.value * scale);
  const tallest = Math.max(...columns.map(columnHeight));
  const stack = (column: Stage[]): void => {
    let y = (tallest - columnHeight(column)) / 2;
    for (const stage of column) {
      stage.y = y;
      y += stage.height + NODE_GAP;
    }
  };
  columns.forEach(stack);
  const centre = (stage: Stage): number => stage.y + stage.height / 2;
  const weighted = (links: readonly Edge[], end: "from" | "to"): number | undefined => {
    const weight = total(links);
    if (weight === 0) return undefined;
    return links.reduce((sum, edge) => sum + centre(stages.get(edge[end])!) * edge.value!, 0) / weight;
  };
  for (let pass = 0; pass < RELAX_PASSES; pass++) {
    const order = pass % 2 === 0 ? columns.slice(1) : columns.slice(0, -1).reverse();
    for (const column of order) {
      const target = new Map(column.map((stage) => [stage, (pass % 2 === 0 ? weighted(stage.inputs, "from") : weighted(stage.outputs, "to")) ?? centre(stage)]));
      column.sort((a, b) => target.get(a)! - target.get(b)!);
      stack(column);
    }
  }
  const labelWidth = (column: readonly Stage[]): number => Math.max(0, ...column.map((stage) => widestLine(labelLines(stage, unit), LABEL_FONT)));
  const lastColumn = columnCount - 1;
  const gaps = columns.slice(0, -1).map((column, index) => {
    const rightOfThis = labelWidth(column);
    const leftOfNext = index + 1 === lastColumn ? labelWidth(columns[index + 1]!) : 0;
    return Math.max(COLUMN_GAP_MIN, rightOfThis + leftOfNext + LABEL_GAP * 2 + COLUMN_GAP_PAD);
  });
  const columnX = [0];
  for (const gap of gaps) columnX.push(columnX.at(-1)! + NODE_WIDTH + gap);
  const xOf = (stage: Stage): number => columnX[stage.column]!;
  const items: SceneItem[] = [];
  const outOffset = new Map<string, number>();
  const inOffset = new Map<string, number>();
  for (const stage of stages.values()) {
    let offset = 0;
    for (const edge of [...stage.outputs].sort((a, b) => centre(stages.get(a.to)!) - centre(stages.get(b.to)!))) {
      outOffset.set(edge.id, offset);
      offset += edge.value! * scale;
    }
    offset = 0;
    for (const edge of [...stage.inputs].sort((a, b) => centre(stages.get(a.from)!) - centre(stages.get(b.from)!))) {
      inOffset.set(edge.id, offset);
      offset += edge.value! * scale;
    }
  }
  for (const edge of edges) {
    const from = stages.get(edge.from);
    const to = stages.get(edge.to);
    if (!from || !to) continue;
    items.push({
      kind: "band",
      role: "band",
      x0: xOf(from) + NODE_WIDTH,
      y0: from.y + (outOffset.get(edge.id) ?? 0),
      x1: xOf(to),
      y1: to.y + (inOffset.get(edge.id) ?? 0),
      thickness: Math.max(1, edge.value! * scale),
      tone: from.tone,
    });
  }
  const line = LABEL_FONT * LINE_HEIGHT_RATIO;
  for (const stage of stages.values()) {
    const x = xOf(stage);
    items.push({ kind: "shape", role: "stage", shape: "bar", x, y: stage.y, width: NODE_WIDTH, height: stage.height, tone: stage.tone });
    const lines = labelLines(stage, unit);
    const onLeft = stage.column === columnCount - 1 && columnCount > 1;
    const top = stage.y + stage.height / 2 - (lines.length * line) / 2;
    const label = textBlock("stage-label", onLeft ? x - LABEL_GAP : x + NODE_WIDTH + LABEL_GAP, top, lines, onLeft ? "end" : "start", LABEL_FONT);
    items.push({ ...label, halo: true });
  }
  return finishScene(items, doc.title);
}

function labelLines(stage: Stage, unit: string | undefined): string[] {
  return [stage.node.label ?? stage.node.id, formatAmount(stage.value, unit)];
}

function total(list: readonly { value?: number | undefined }[]): number {
  return list.reduce((sum, item) => sum + (item.value ?? 0), 0);
}

function columnHeight(column: readonly Stage[]): number {
  if (column.length === 0) return 0;
  return column.reduce((sum, stage) => sum + stage.height, 0) + NODE_GAP * (column.length - 1);
}
