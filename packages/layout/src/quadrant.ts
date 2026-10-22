import { measureText, wrapText } from "@dg/fonts";
import type { Document } from "@dg/model";
import { LINE_HEIGHT_RATIO, finishScene, textBlock, type Scene, type SceneItem } from "./scene.ts";

const PLOT = 440;
const HALF = PLOT / 2;
const GAP = 3;
const QUADRANT_FONT = 14;
const POINT_FONT = 13;
const AXIS_FONT = 13;
const POINT_SIZE = 12;
const POINT_LABEL_GAP = 8;
const AXIS_GAP = 12;
const Y_AXIS_WIDTH = 120;
const QUADRANT_PAD = 14;

const QUADRANTS = [
  { slot: "topLeft", column: 0, row: 0, tone: 1 },
  { slot: "topRight", column: 1, row: 0, tone: 0 },
  { slot: "bottomLeft", column: 0, row: 1, tone: 5 },
  { slot: "bottomRight", column: 1, row: 1, tone: 3 },
] as const;

export function layoutQuadrant(doc: Document): Scene {
  const meta = doc.meta ?? {};
  const items: SceneItem[] = [];
  for (const quadrant of QUADRANTS) {
    const x = quadrant.column * (HALF + GAP / 2);
    const y = quadrant.row * (HALF + GAP / 2);
    const size = HALF - GAP / 2;
    items.push({ kind: "shape", role: "quadrant", shape: "region", x, y, width: size, height: size, tone: quadrant.tone });
    const label = meta[quadrant.slot];
    if (label === undefined) continue;
    const lines = wrapText(label, QUADRANT_FONT, size - QUADRANT_PAD * 2, "semibold");
    items.push(textBlock("quadrant-label", x + size / 2, y + QUADRANT_PAD, lines, "middle", QUADRANT_FONT, "semibold"));
  }
  const axisLine = AXIS_FONT * LINE_HEIGHT_RATIO;
  const below = PLOT + AXIS_GAP;
  for (const [key, centre] of [["xLow", HALF / 2], ["xHigh", HALF + HALF / 2]] as const) {
    const text = meta[key];
    if (text !== undefined) items.push(textBlock("axis-label", centre, below, wrapText(text, AXIS_FONT, HALF - 20), "middle", AXIS_FONT));
  }
  for (const [key, centre] of [["yHigh", HALF / 2], ["yLow", HALF + HALF / 2]] as const) {
    const text = meta[key];
    if (text === undefined) continue;
    const lines = wrapText(text, AXIS_FONT, Y_AXIS_WIDTH);
    items.push(textBlock("axis-label", -AXIS_GAP, centre - (lines.length * axisLine) / 2, lines, "end", AXIS_FONT));
  }
  const pointLine = POINT_FONT * LINE_HEIGHT_RATIO;
  for (const node of doc.nodes) {
    if (node.type !== "point") continue;
    const px = clamp(Number(node.attrs.x ?? 0)) * PLOT;
    const py = (1 - clamp(Number(node.attrs.y ?? 0))) * PLOT;
    items.push({ kind: "shape", role: "point", shape: "point", x: px - POINT_SIZE / 2, y: py - POINT_SIZE / 2, width: POINT_SIZE, height: POINT_SIZE });
    const label = node.label ?? node.id;
    const width = measureText(label, POINT_FONT);
    const toLeft = px + POINT_SIZE / 2 + POINT_LABEL_GAP + width > PLOT;
    const x = toLeft ? px - POINT_SIZE / 2 - POINT_LABEL_GAP : px + POINT_SIZE / 2 + POINT_LABEL_GAP;
    items.push({ ...textBlock("point-label", x, py - pointLine / 2, [label], toLeft ? "end" : "start", POINT_FONT), halo: true });
  }
  return finishScene(items, doc.title);
}

function clamp(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}
