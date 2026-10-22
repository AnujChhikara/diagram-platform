import { wrapText } from "@dg/fonts";
import type { Document } from "@dg/model";
import { LINE_HEIGHT_RATIO, finishScene, textBlock, type Point, type Scene, type SceneItem } from "./scene.ts";

const RADIUS = 150;
const SET_FONT = 15;
const REGION_FONT = 13;
const NAME_GAP = 10;
const SET_TONES = [0, 1, 3] as const;
const MAX_SETS = 3;

const CENTRES: Record<number, readonly Point[]> = {
  1: [{ x: 0, y: 0 }],
  2: [
    { x: -0.55, y: 0 },
    { x: 0.55, y: 0 },
  ],
  3: [
    { x: -0.52, y: -0.3 },
    { x: 0.52, y: -0.3 },
    { x: 0, y: 0.6 },
  ],
};

const REGIONS: Record<number, Record<string, { at: Point; width: number }>> = {
  1: { "0": { at: { x: 0, y: 0 }, width: 1.4 } },
  2: {
    "0": { at: { x: -1, y: 0 }, width: 0.85 },
    "1": { at: { x: 1, y: 0 }, width: 0.85 },
    "0,1": { at: { x: 0, y: 0 }, width: 0.7 },
  },
  3: {
    "0": { at: { x: -0.87, y: -0.55 }, width: 0.7 },
    "1": { at: { x: 0.87, y: -0.55 }, width: 0.7 },
    "2": { at: { x: 0, y: 1.05 }, width: 0.8 },
    "0,1": { at: { x: 0, y: -0.76 }, width: 0.6 },
    "0,2": { at: { x: -0.64, y: 0.37 }, width: 0.5 },
    "1,2": { at: { x: 0.64, y: 0.37 }, width: 0.5 },
    "0,1,2": { at: { x: 0, y: 0.02 }, width: 0.48 },
  },
};

export function vennRegionKey(doc: Document, sets: readonly string[]): string | undefined {
  const order = doc.nodes.filter((node) => node.type === "set").map((node) => node.id).slice(0, MAX_SETS);
  const indexes = sets.map((id) => order.indexOf(id));
  if (indexes.some((index) => index < 0)) return undefined;
  return [...indexes].sort((a, b) => a - b).join(",");
}

export function layoutVenn(doc: Document): Scene {
  const sets = doc.nodes.filter((node) => node.type === "set").slice(0, MAX_SETS);
  const count = Math.max(1, sets.length);
  const centres = CENTRES[count]!;
  const items: SceneItem[] = [];
  const labels: SceneItem[] = [];
  const setLine = SET_FONT * LINE_HEIGHT_RATIO;
  sets.forEach((set, index) => {
    const centre = centres[index]!;
    const cx = centre.x * RADIUS;
    const cy = centre.y * RADIUS;
    items.push({ kind: "shape", role: "set", shape: "circle", x: cx - RADIUS, y: cy - RADIUS, width: RADIUS * 2, height: RADIUS * 2, tone: SET_TONES[index]! });
    const lines = wrapText(set.label ?? set.id, SET_FONT, RADIUS * 1.6, "semibold");
    const below = count === 3 && index === 2;
    const top = below ? cy + RADIUS + NAME_GAP : cy - RADIUS - NAME_GAP - lines.length * setLine;
    labels.push(textBlock("set-label", cx, top, lines, "middle", SET_FONT, "semibold"));
  });
  const regionLine = REGION_FONT * LINE_HEIGHT_RATIO;
  const texts = new Map<string, string[]>();
  for (const node of doc.nodes) {
    if (node.type !== "overlap") continue;
    const key = vennRegionKey(doc, (node.attrs.sets ?? "").split(","));
    if (key === undefined) continue;
    texts.set(key, [...(texts.get(key) ?? []), node.label ?? ""]);
  }
  for (const [key, entries] of texts) {
    const region = REGIONS[count]?.[key];
    if (!region) continue;
    const lines = entries.flatMap((entry) => wrapText(entry, REGION_FONT, region.width * RADIUS));
    const top = region.at.y * RADIUS - (lines.length * regionLine) / 2;
    labels.push(textBlock("region-label", region.at.x * RADIUS, top, lines, "middle", REGION_FONT));
  }
  return finishScene([...items, ...labels], doc.title);
}
