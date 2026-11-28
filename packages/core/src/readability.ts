import { itemBounds, type BandItem, type Bounds, type LineItem, type Point, type Scene, type ShapeItem, type TextItem } from "@dg/layout";
import { smallestTextPoints } from "./text-metrics.ts";

export type Readability = {
  overlappingNodes: number;
  strangersInGroups: number;
  edgesThroughLabels: number;
  bandsThroughBars: number;
  edgesThroughNodes: number;
  crossings: number;
  overlappingText: number;
  /** Smallest non-title text in pt at Google Docs page width; 99 when the scene has no text. */
  smallestTextAtPageWidth: number;
  aspect: number;
  penalty: number;
};

const BOX_ROLES = new Set(["node", "record", "c4", "member", "topic", "participant"]);
const EDGE_ROLES = new Set(["edge"]);
const DOCS_PAGE_WIDTH = 624;
const NO_TEXT_POINTS = 99;
export const READABLE_POINTS = 7;
export const MAX_ASPECT = 5;
const INSET = 4;
const OVERLAP_AREA = 4;
const TEXT_OVERLAP_AREA = 30;

export const READABILITY_POINTS = 30;

function area(a: Bounds, b: Bounds): number {
  const width = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const height = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return width > 0 && height > 0 ? width * height : 0;
}

function inset(bounds: Bounds, by: number): Bounds {
  return { minX: bounds.minX + by, minY: bounds.minY + by, maxX: bounds.maxX - by, maxY: bounds.maxY - by };
}

function inside(point: Point, box: Bounds): boolean {
  return point.x > box.minX && point.x < box.maxX && point.y > box.minY && point.y < box.maxY;
}

function segmentCrossesBox(a: Point, b: Point, box: Bounds): boolean {
  let start = 0;
  let end = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clips: [number, number][] = [
    [-dx, a.x - box.minX],
    [dx, box.maxX - a.x],
    [-dy, a.y - box.minY],
    [dy, box.maxY - a.y],
  ];
  for (const [p, q] of clips) {
    if (p === 0) {
      if (q <= 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) start = Math.max(start, t);
    else end = Math.min(end, t);
    if (start >= end) return false;
  }
  return end - start > 1e-6;
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const near = (p: Point, q: Point): boolean => Math.abs(p.x - q.x) < 1 && Math.abs(p.y - q.y) < 1;
  if (near(a, c) || near(a, d) || near(b, c) || near(b, d)) return false;
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function segments(line: LineItem): [Point, Point][] {
  const result: [Point, Point][] = [];
  for (let index = 1; index < line.points.length; index++) result.push([line.points[index - 1]!, line.points[index]!]);
  return result;
}

function strangers(scene: Scene): number {
  const handles = scene.handles ?? [];
  let count = 0;
  for (const group of handles) {
    if (!group.group || group.frameHeight === undefined) continue;
    const frame = { minX: group.x, minY: group.y, maxX: group.x + group.width, maxY: group.y + group.frameHeight };
    const members = new Set(group.descendants ?? []);
    for (const other of handles) {
      if (other.group || other.id === group.id || members.has(other.id)) continue;
      const box = { minX: other.x, minY: other.y, maxX: other.x + other.width, maxY: other.y + other.height };
      if (area(frame, box) > OVERLAP_AREA) count++;
    }
  }
  return count;
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
  const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / length));
  return Math.hypot(point.x - (a.x + t * (b.x - a.x)), point.y - (a.y + t * (b.y - a.y)));
}

const OWN_LABEL_DISTANCE = 4;

function labelHits(lines: readonly LineItem[], labels: readonly TextItem[]): number {
  let count = 0;
  for (const label of labels) {
    const bounds = itemBounds(label);
    const centre = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
    const core = inset(bounds, 2);
    for (const line of lines) {
      const own = label.owner !== undefined ? line.owner === label.owner : segments(line).some(([a, b]) => distanceToSegment(centre, a, b) < OWN_LABEL_DISTANCE);
      if (!own && segments(line).some(([a, b]) => segmentCrossesBox(a, b, core))) count++;
    }
  }
  return count;
}

const BAND_SAMPLES = 48;

function bandHits(scene: Scene): number {
  const bands = scene.items.filter((item): item is BandItem => item.kind === "band");
  const bars = scene.items.filter((item): item is ShapeItem => item.kind === "shape" && item.role === "stage");
  let count = 0;
  for (const band of bands) {
    const middle = (band.x0 + band.x1) / 2;
    const at = (t: number): Point => {
      const u = 1 - t;
      return {
        x: u ** 3 * band.x0 + 3 * u * u * t * middle + 3 * u * t * t * middle + t ** 3 * band.x1,
        y: u ** 3 * band.y0 + 3 * u * u * t * band.y0 + 3 * u * t * t * band.y1 + t ** 3 * band.y1,
      };
    };
    for (const bar of bars) {
      if (bar.x <= band.x0 + 1 || bar.x + bar.width >= band.x1 - 1) continue;
      const hit = Array.from({ length: BAND_SAMPLES + 1 }, (_, index) => at(index / BAND_SAMPLES)).some(
        (point) => point.x >= bar.x && point.x <= bar.x + bar.width && point.y < bar.y + bar.height && point.y + band.thickness > bar.y,
      );
      if (hit) count++;
    }
  }
  return count;
}

export function readability(scene: Scene): Readability {
  const boxes = scene.items.filter((item): item is ShapeItem => item.kind === "shape" && BOX_ROLES.has(item.role)).map(itemBounds);
  const lines = scene.items.filter((item): item is LineItem => item.kind === "line" && EDGE_ROLES.has(item.role) && !item.curve);
  const texts = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role !== "title");

  let overlappingNodes = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (area(boxes[i]!, boxes[j]!) > OVERLAP_AREA) overlappingNodes++;

  let edgesThroughNodes = 0;
  for (const line of lines) {
    const first = line.points[0]!;
    const last = line.points.at(-1)!;
    for (const box of boxes) {
      const core = inset(box, INSET);
      if (inside(first, box) || inside(last, box)) continue;
      if (segments(line).some(([a, b]) => segmentCrossesBox(a, b, core))) edgesThroughNodes++;
    }
  }

  const strangersInGroups = strangers(scene);
  const edgesThroughLabels = labelHits(lines, texts.filter((text) => text.role === "edge-label"));
  const bandsThroughBars = bandHits(scene);

  let crossings = 0;
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      for (const [a, b] of segments(lines[i]!)) for (const [c, d] of segments(lines[j]!)) if (segmentsCross(a, b, c, d)) crossings++;
    }
  }

  const textBounds = texts.map(itemBounds);
  let overlappingText = 0;
  for (let i = 0; i < textBounds.length; i++) for (let j = i + 1; j < textBounds.length; j++) if (area(textBounds[i]!, textBounds[j]!) > TEXT_OVERLAP_AREA) overlappingText++;

  const smallestText = smallestTextPoints(scene, { width: DOCS_PAGE_WIDTH });
  const smallestTextAtPageWidth = smallestText ?? NO_TEXT_POINTS;
  const aspect = Math.round((Math.max(scene.width, scene.height) / Math.max(1, Math.min(scene.width, scene.height))) * 10) / 10;

  const penalty =
    Math.min(12, overlappingNodes * 6) +
    Math.min(12, strangersInGroups * 6) +
    Math.min(6, edgesThroughLabels * 2) +
    Math.min(6, bandsThroughBars * 3) +
    Math.min(9, edgesThroughNodes * 3) +
    Math.min(6, Math.max(0, crossings - 1) * 1.5) +
    Math.min(6, overlappingText * 2) +
    (smallestTextAtPageWidth < READABLE_POINTS ? 6 : 0) +
    (aspect > MAX_ASPECT ? 3 : 0);
  return { overlappingNodes, strangersInGroups, edgesThroughLabels, bandsThroughBars, edgesThroughNodes, crossings, overlappingText, smallestTextAtPageWidth, aspect, penalty: Math.min(READABILITY_POINTS, penalty) };
}

export function layoutNotes(scene: Scene, turnable = true, quality: Readability = readability(scene), direction?: "down" | "up" | "right" | "left"): string[] {
  function remedy(): string {
    if (!turnable) return "shorten labels, or split it into smaller diagrams";
    const wider = scene.width >= scene.height;
    if (wider) {
      // diagram is wider than tall
      if (direction === "down" || direction === "up") {
        return "it is too wide even top to bottom: split it into views, put nodes in groups, or shorten labels";
      }
      return "use direction down, or split it into views";
    } else {
      // diagram is taller than wide
      if (direction === "right" || direction === "left") {
        return "it is too tall even left to right: split it into views, put nodes in groups, or shorten labels";
      }
      return "use direction right, or split it into views";
    }
  }
  const notes: string[] = [];
  if (quality.overlappingNodes > 0) notes.push(`${quality.overlappingNodes} pair${quality.overlappingNodes === 1 ? " of nodes overlaps" : "s of nodes overlap"}; move or remove a pin`);
  if (quality.strangersInGroups > 0) notes.push(`${quality.strangersInGroups} node${quality.strangersInGroups === 1 ? " sits" : "s sit"} inside a group frame without belonging to it; move the pin that stretched the group, or put the node in the group`);
  if (quality.edgesThroughLabels > 0) notes.push(`${quality.edgesThroughLabels} edge${quality.edgesThroughLabels === 1 ? " runs" : "s run"} through another edge's label; shorten the label or move a node`);
  if (quality.bandsThroughBars > 0) notes.push(`${quality.bandsThroughBars} flow${quality.bandsThroughBars === 1 ? " passes" : "s pass"} behind a stage it does not belong to; a flow that skips a column hides part of another stage`);
  if (quality.edgesThroughNodes > 0) notes.push(`${quality.edgesThroughNodes} edge${quality.edgesThroughNodes === 1 ? " passes" : "s pass"} through a node; try the other direction or pin the node`);
  if (quality.crossings > 1) notes.push(`${quality.crossings} edge crossings; reordering declarations or switching direction may untangle them`);
  if (quality.overlappingText > 0) notes.push(`${quality.overlappingText} pair${quality.overlappingText === 1 ? " of labels overlaps" : "s of labels overlap"}; shorten labels or move a node`);
  if (quality.smallestTextAtPageWidth < READABLE_POINTS) {
    notes.push(`at Google Docs page width the smallest text is ${quality.smallestTextAtPageWidth} pt (aim for ${READABLE_POINTS} or more): the diagram is ${scene.width}×${scene.height}; ${remedy()}`);
  } else if (quality.aspect > MAX_ASPECT) {
    notes.push(`the diagram is ${quality.aspect}:1, a thin strip on a page; ${remedy()}`);
  }
  return notes;
}
