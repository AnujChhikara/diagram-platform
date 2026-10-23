import { measureText, type FontWeight } from "@dg/fonts";
import type { EdgeEnd, EdgeStyle } from "@dg/model";

export type Point = { x: number; y: number };

export type ShapeKind =
  | "ellipse"
  | "box"
  | "dashed"
  | "cylinder"
  | "queue"
  | "person"
  | "note"
  | "frame"
  | "tab"
  | "terminal"
  | "decision"
  | "state"
  | "group"
  | "record"
  | "topic"
  | "bar"
  | "milestone"
  | "lane"
  | "initial"
  | "final"
  | "choice"
  | "event"
  | "member"
  | "c4"
  | "icon"
  | "point"
  | "circle"
  | "region"
  | "connector";

export type Role =
  | "series"
  | "title"
  | "participant"
  | "participant-label"
  | "lifeline"
  | "message"
  | "message-label"
  | "note"
  | "note-label"
  | "fragment"
  | "fragment-tab"
  | "fragment-label"
  | "fragment-guard"
  | "fragment-divider"
  | "node"
  | "node-label"
  | "group"
  | "group-label"
  | "edge"
  | "edge-label"
  | "record"
  | "record-title"
  | "record-stereotype"
  | "record-field"
  | "record-type"
  | "record-key"
  | "record-rule"
  | "topic"
  | "topic-label"
  | "axis-label"
  | "grid"
  | "section-label"
  | "task-label"
  | "task-meta"
  | "bar"
  | "dependency"
  | "c4"
  | "c4-text"
  | "lane"
  | "lane-label"
  | "event"
  | "event-label"
  | "period-label"
  | "member"
  | "member-name"
  | "member-role"
  | "state-label"
  | "icon"
  | "node-caption"
  | "quadrant"
  | "quadrant-label"
  | "point"
  | "point-label"
  | "stage"
  | "stage-label"
  | "band"
  | "set"
  | "set-label"
  | "region-label"
  | "connector"
  | "connector-label";

export type LineStyle = EdgeStyle | "lifeline" | "divider" | "rule" | "grid";

export type ShapeItem = {
  kind: "shape";
  shape: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  role: Role;
  header?: number;
  tone?: number;
  variant?: string;
  glyph?: string;
};

export type BandItem = {
  kind: "band";
  role: Role;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  thickness: number;
  tone: number;
};

export type TextItem = {
  kind: "text";
  x: number;
  y: number;
  lines: string[];
  size: number;
  weight: FontWeight;
  anchor: "start" | "middle" | "end";
  role: Role;
  halo?: boolean;
  italic?: boolean;
  variant?: string;
  owner?: string;
};

export type LineItem = {
  kind: "line";
  points: Point[];
  style: LineStyle;
  role: Role;
  ends?: { start?: EdgeEnd; end?: EdgeEnd };
  curve?: boolean;
  tone?: number;
  owner?: string;
};

export type PathItem={kind:"path";role:Role;x:number;y:number;width:number;height:number;path:string;tone:number;opacity?:number};
export type SceneItem = ShapeItem | TextItem | LineItem | BandItem | PathItem;

export type Handle = { id: string; label: string; x: number; y: number; width: number; height: number; group: boolean; pinned: boolean; descendants?: string[]; frameHeight?: number };

export type Scene = { width: number; height: number; title?: string; items: SceneItem[]; offset?: Point; handles?: Handle[] };

export const LINE_HEIGHT_RATIO = 1.4;
export const SCENE_MARGIN = 24;
export const TITLE_FONT = 18;
export const TITLE_GAP = 18;
export const ASCENT_RATIO = 0.97;

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

export const EMPTY_BOUNDS: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

export function union(a: Bounds, b: Bounds): Bounds {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

export function isEmpty(bounds: Bounds): boolean {
  return bounds.minX > bounds.maxX;
}

export function itemBounds(item: SceneItem): Bounds {
  if (item.kind === "shape" || item.kind === "path") {
    return { minX: item.x, minY: item.y, maxX: item.x + item.width, maxY: item.y + item.height };
  }
  if (item.kind === "band") {
    return {
      minX: Math.min(item.x0, item.x1),
      minY: Math.min(item.y0, item.y1),
      maxX: Math.max(item.x0, item.x1),
      maxY: Math.max(item.y0, item.y1) + item.thickness,
    };
  }
  if (item.kind === "line") {
    return item.points.reduce<Bounds>(
      (bounds, point) => union(bounds, { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y }),
      EMPTY_BOUNDS,
    );
  }
  const width = Math.max(0, ...item.lines.map((line) => measureText(line, item.size, item.weight)));
  const left = item.anchor === "start" ? item.x : item.anchor === "middle" ? item.x - width / 2 : item.x - width;
  const top = item.y - item.size * ASCENT_RATIO;
  const height = item.size * LINE_HEIGHT_RATIO * (item.lines.length - 1) + item.size * 1.2;
  return { minX: left, minY: top, maxX: left + width, maxY: top + height };
}

export function sceneBounds(items: readonly SceneItem[]): Bounds {
  return items.reduce((bounds, item) => union(bounds, itemBounds(item)), EMPTY_BOUNDS);
}

export function translate(items: readonly SceneItem[], dx: number, dy: number): SceneItem[] {
  return items.map((item) => {
    if (item.kind === "line") {
      return { ...item, points: item.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) };
    }
    if (item.kind === "band") return { ...item, x0: item.x0 + dx, y0: item.y0 + dy, x1: item.x1 + dx, y1: item.y1 + dy };
    return { ...item, x: item.x + dx, y: item.y + dy };
  });
}

export function fitScene(items: readonly SceneItem[], margin: number, title?: string): Scene {
  const bounds = sceneBounds(items);
  const offset = { x: margin - bounds.minX, y: margin - bounds.minY };
  const placed = translate(items, offset.x, offset.y);
  const scene: Scene = {
    width: Math.ceil(bounds.maxX - bounds.minX + margin * 2),
    height: Math.ceil(bounds.maxY - bounds.minY + margin * 2),
    items: placed,
    offset,
  };
  if (title !== undefined) scene.title = title;
  return scene;
}

export function textBlock(
  role: Role,
  x: number,
  top: number,
  lines: string[],
  anchor: TextItem["anchor"],
  size: number,
  weight: FontWeight = "regular",
): TextItem {
  const lineHeight = size * LINE_HEIGHT_RATIO;
  return { kind: "text", role, x, y: top + (lineHeight - size) / 2 + size * ASCENT_RATIO, lines, size, weight, anchor };
}

export function finishScene(items: readonly SceneItem[], title: string | undefined): Scene {
  if(items.length===0) return finishScene([textBlock("node-label",0,0,["No items yet"],"start",14)],title);
  if (title === undefined) return fitScene(items, SCENE_MARGIN);
  const bounds = sceneBounds(items);
  const heading: TextItem = {
    kind: "text",
    role: "title",
    x: bounds.minX,
    y: bounds.minY - TITLE_GAP,
    lines: [title],
    size: TITLE_FONT,
    weight: "semibold",
    anchor: "start",
  };
  return fitScene([heading, ...items], SCENE_MARGIN, title);
}
