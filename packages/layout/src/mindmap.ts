import type { ElkNode } from "elkjs/lib/elk-api.js";
import { elk } from "./elk.ts";
import { widestLine, wrapText, type FontWeight } from "@dg/fonts";
import type { Document, Node } from "@dg/model";
import { LINE_HEIGHT_RATIO, finishScene, textBlock, type Scene, type SceneItem, type ShapeKind } from "./scene.ts";

type Level = { font: number; weight: FontWeight; padX: number; padY: number; maxText: number; shape: ShapeKind };

const LEVELS: Level[] = [
  { font: 17, weight: "semibold", padX: 22, padY: 14, maxText: 220, shape: "terminal" },
  { font: 14, weight: "semibold", padX: 14, padY: 9, maxText: 200, shape: "topic" },
  { font: 13, weight: "regular", padX: 10, padY: 6, maxText: 220, shape: "topic" },
];

const TONES = 6;


type Placed = { node: Node; depth: number; tone: number; lines: string[]; level: Level };

function levelFor(depth: number): Level {
  return LEVELS[Math.min(depth, LEVELS.length - 1)]!;
}

export function topicTree(doc: Document): Placed[] {
  const byId = new Map(doc.nodes.map((node) => [node.id, node]));
  const placed: Placed[] = [];
  const info = new Map<string, { depth: number; tone: number }>();
  let branch = 0;
  for (const node of doc.nodes) {
    const parent = node.parent === undefined ? undefined : info.get(node.parent);
    const depth = parent ? parent.depth + 1 : 0;
    const tone = depth === 0 ? -1 : depth === 1 ? branch++ % TONES : parent!.tone;
    info.set(node.id, { depth, tone });
    const level = levelFor(depth);
    const lines = wrapText(node.label ?? node.id, level.font, level.maxText, level.weight);
    placed.push({ node: byId.get(node.id)!, depth, tone, lines, level });
  }
  return placed;
}

export async function layoutMindmap(doc: Document): Promise<Scene> {
  const placed = topicTree(doc);
  const byId = new Map(placed.map((entry) => [entry.node.id, entry]));
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.spacing.nodeNodeBetweenLayers": "48",
      "elk.spacing.nodeNode": "12",
    },
    children: placed.map((entry) => {
      const width = widestLine(entry.lines, entry.level.font, entry.level.weight) + entry.level.padX * 2;
      const height = entry.lines.length * entry.level.font * LINE_HEIGHT_RATIO + entry.level.padY * 2;
      return { id: entry.node.id, width: Math.ceil(width), height: Math.ceil(height) };
    }),
    edges: placed
      .filter((entry) => entry.node.parent !== undefined)
      .map((entry) => ({ id: `link-${entry.node.id}`, sources: [entry.node.parent!], targets: [entry.node.id] })),
  };
  const result = await elk().layout(graph);
  const boxes = new Map((result.children ?? []).map((child) => [child.id, child]));
  const links: SceneItem[] = [];
  const shapes: SceneItem[] = [];
  for (const entry of placed) {
    const box = boxes.get(entry.node.id)!;
    const x = box.x ?? 0;
    const y = box.y ?? 0;
    const width = box.width ?? 0;
    const height = box.height ?? 0;
    const shape: SceneItem = { kind: "shape", role: "topic", shape: entry.level.shape, x, y, width, height };
    shapes.push(entry.tone >= 0 ? { ...shape, tone: entry.tone } : shape);
    const textHeight = entry.lines.length * entry.level.font * LINE_HEIGHT_RATIO;
    shapes.push(textBlock("topic-label", x + width / 2, y + (height - textHeight) / 2, entry.lines, "middle", entry.level.font, entry.level.weight));
    const parent = entry.node.parent === undefined ? undefined : boxes.get(entry.node.parent);
    if (parent && byId.has(entry.node.parent!)) {
      links.push({
        kind: "line",
        role: "edge",
        style: "rule",
        curve: true,
        tone: entry.tone,
        points: [
          { x: (parent.x ?? 0) + (parent.width ?? 0), y: (parent.y ?? 0) + (parent.height ?? 0) / 2 },
          { x, y: y + height / 2 },
        ],
      });
    }
  }
  return finishScene([...links, ...shapes], doc.title);
}
