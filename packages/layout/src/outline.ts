import { widestLine, wrapText } from "@dg/fonts";
import type { Document, Node } from "@dg/model";
import { LINE_HEIGHT_RATIO, finishScene, textBlock, type Scene, type SceneItem } from "./scene.ts";

const FONT = 14;
const MAX_TEXT_WIDTH = 300;
const PAD_X = 10;
const PAD_Y = 5;
const ACCENT = 3;
const INDENT = 30;
const TRACK_START = 4;
const TRACK_STEP = 3;
const TRACK_CLEARANCE = 4;
const ROW_GAP = 6;
const MIN_WIDTH = 64;
const TONES = 6;

type Entry = {
  node: Node;
  depth: number;
  lines: string[];
  width: number;
  height: number;
  x: number;
  y: number;
};

/** A compact, source-order DFS outline used only by tree diagrams. */
export function layoutTreeOutline(doc: Document): Scene {
  const children = new Map<string, Node[]>();
  for (const node of doc.nodes) {
    if (node.parent === undefined) continue;
    const list = children.get(node.parent) ?? [];
    list.push(node);
    children.set(node.parent, list);
  }

  const ordered: { node: Node; depth: number }[] = [];
  const roots = doc.nodes.filter((node) => node.parent === undefined);
  const stack = roots.slice().reverse().map((node) => ({ node, depth: 0 }));
  const visited = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current.node.id)) continue;
    visited.add(current.node.id);
    ordered.push(current);
    const descendants = children.get(current.node.id) ?? [];
    for (let index = descendants.length - 1; index >= 0; index--) {
      stack.push({ node: descendants[index]!, depth: current.depth + 1 });
    }
  }
  // Keep malformed in-memory documents finite and lossless as well; compiled valid trees
  // always reach every node from their sole root.
  for (const node of doc.nodes) {
    if (!visited.has(node.id)) ordered.push({ node, depth: node.parent ? (ordered.find((item) => item.node.id === node.parent)?.depth ?? 0) + 1 : 0 });
  }

  // Every depth gets its own connector track, so the gutter must hold the deepest one.
  const maxDepth = ordered.reduce((deepest, item) => Math.max(deepest, item.depth), 0);
  const gutter = TRACK_START + maxDepth * TRACK_STEP + TRACK_CLEARANCE;
  const trackX = (depth: number) => TRACK_START + (depth - 1) * TRACK_STEP;

  let y = 0;
  const entries: Entry[] = ordered.map(({ node, depth }) => {
    const label = node.label ?? node.id;
    const lines = wrapText(label, FONT, MAX_TEXT_WIDTH, "semibold");
    const width = Math.ceil(Math.max(MIN_WIDTH, widestLine(lines, FONT, "semibold") + PAD_X * 2));
    const height = Math.ceil(PAD_Y * 2 + ACCENT + lines.length * FONT * LINE_HEIGHT_RATIO);
    const entry = { node, depth, lines, width, height, x: gutter + depth * INDENT, y };
    y += height + ROW_GAP;
    return entry;
  });

  const byId = new Map(entries.map((entry) => [entry.node.id, entry]));
  const lines: SceneItem[] = [];
  for (const entry of entries) {
    if (entry.node.parent === undefined) continue;
    const parent = byId.get(entry.node.parent);
    if (!parent) continue;
    const parentY = parent.y + parent.height / 2;
    const childY = entry.y + entry.height / 2;
    // Every route stays in the reserved left gutter; only its endpoints touch row borders.
    const track = trackX(entry.depth);
    lines.push({
      kind: "line",
      role: "edge",
      style: "rule",
      owner: entry.node.id,
      points: [
        { x: parent.x, y: parentY },
        { x: track, y: parentY },
        { x: track, y: childY },
        { x: entry.x, y: childY },
      ],
    });
  }

  const shapes: SceneItem[] = [];
  for (const entry of entries) {
    const tone = entry.depth === 0 ? 0 : (entry.depth - 1) % TONES;
    shapes.push({ kind: "shape", role: "member", shape: "member", x: entry.x, y: entry.y, width: entry.width, height: entry.height, tone, header: ACCENT });
    shapes.push({
      ...textBlock("member-name", entry.x + PAD_X, entry.y + ACCENT + PAD_Y, entry.lines, "start", FONT, "semibold"),
      owner: entry.node.id,
    });
  }

  return finishScene([...lines, ...shapes], doc.title);
}
