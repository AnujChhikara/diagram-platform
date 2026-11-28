import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api.js";
import { elk } from "./elk.ts";
import { widestLine, wrapText } from "@dg/fonts";
import { KINDS, NODE_INFO, iconSpec, type IconSpec, isContainer, isRecordType, type Direction, type KindSpec, type Document, type Edge, type EdgeEnd, type Node, type NodeType } from "@dg/model";
import { c4Items, c4Size } from "./c4.ts";
import { recordItems, recordSize } from "./records.ts";
import { applyPins, rankPins } from "./pins.ts";
import { LINE_HEIGHT_RATIO, finishScene, itemBounds, textBlock, type Bounds, type Handle, type Point, type Scene, type SceneItem, type ShapeKind } from "./scene.ts";

const FONT = 14;
const LINE = FONT * LINE_HEIGHT_RATIO;
const LABEL_FONT = 13;
const LABEL_LINE = LABEL_FONT * LINE_HEIGHT_RATIO;
const NODE_PAD_X = 16;
const NODE_PAD_Y = 12;
const NODE_MIN_WIDTH = 120;
const NODE_MIN_HEIGHT = 46;
const NODE_MAX_TEXT = 180;
const DECISION_MAX_TEXT = 150;
const PERSON_GLYPH = 24;
const CYLINDER_RIM = 10;
const QUEUE_RIM = 14;
const GROUP_LABEL_HEIGHT = 30;
const GROUP_PAD = 16;
const EDGE_LABEL_PAD = 4;
const EDGE_LABEL_MAX_TEXT = 160;
const ICON_SIZE = 32;
const ICON_GAP = 10;
const ICON_PAD = 12;
const ICON_NODE_MIN_HEIGHT = 56;
const CAPTION_FONT = 11.5;
const CAPTION_LINE = CAPTION_FONT * LINE_HEIGHT_RATIO;
const ICON_SHAPES = new Set<ShapeKind>(["box", "dashed", "person", "cylinder", "queue", "state", "terminal"]);

const SHAPE_FOR_TYPE = Object.fromEntries(Object.entries(NODE_INFO).map(([type, info]) => [type, info.shape])) as Record<NodeType, ShapeKind>;



const ELK_DIRECTION: Record<Direction, string> = { right: "RIGHT", down: "DOWN" };

export type GraphContext = { nodes?: readonly Node[]; edges?: readonly Edge[] };

type Placed = { node: Node; lines: string[] };
const groupHeader = (entry:Placed):number => Math.max(GROUP_LABEL_HEIGHT,entry.lines.length*LINE+8);

const PSEUDO_SIZE = 22;
const CHOICE_SIZE = 36;

type Box = { x: number; y: number; width: number; height: number };


export const WIDE_RATIO_THRESHOLD = 3;
export const TARGET_ASPECT_RATIO = 1.6;
export const WIDE_LAYER_BOUND = 4;
export const SMALL_DIAGRAM_NODE_COUNT = 20;

export async function layoutGraph(doc: Document, context: GraphContext = {}): Promise<Scene> {
  const { nodes, edges } = visibleGraph(doc, context);
  const placed = new Map(nodes.map((node) => [node.id, { node, lines: nodeLines(node) }]));
  const direction = doc.view?.direction ?? KINDS[doc.kind].direction ?? "right";
  const graph: ElkNode = {
    id: "root",
    layoutOptions: rootOptions(direction),
    children: elkChildren(undefined, nodes, placed, KINDS[doc.kind]),
    edges: edges.map((edge, index) => elkEdge(edge, index, flipsForLayout(doc, edge))),
  };
  let result = await elk().layout(graph);
  const isChart = doc.kind === "flow";
  const isSmall = nodes.length < SMALL_DIAGRAM_NODE_COUNT;
  if (!isChart && !isSmall && (result.height ?? 0) > 0 && (result.width ?? 0) / (result.height ?? 1) > WIDE_RATIO_THRESHOLD) {
    const secondOptions: Record<string, string> = {
      ...rootOptions(direction),
      "elk.aspectRatio": String(TARGET_ASPECT_RATIO),
    };
    if (direction === "down") {
      secondOptions["elk.layered.layering.strategy"] = "COFFMAN_GRAHAM";
      secondOptions["elk.layered.layering.coffmanGraham.layerBound"] = String(WIDE_LAYER_BOUND);
    } else {
      secondOptions["elk.layered.wrapping.strategy"] = "MULTI_EDGE";
      secondOptions["elk.layered.thoroughness"] = "20";
    }
    const secondGraph: ElkNode = {
      id: "root",
      layoutOptions: secondOptions,
      children: elkChildren(undefined, nodes, placed, KINDS[doc.kind]),
      edges: edges.map((edge, index) => elkEdge(edge, index, flipsForLayout(doc, edge))),
    };
    result = await elk().layout(secondGraph);
  }
  const pins = doc.layout?.pins ?? {};
  const ranked = rankPins(result, doc.layout?.ranks ?? [], direction === "right" ? "x" : "y", pins);
  const applied = { ...ranked, ...pins };
  if (Object.keys(applied).length > 0) applyPins(result, applied, { top: GROUP_LABEL_HEIGHT + 6, side: GROUP_PAD });
  const groups: SceneItem[] = [];
  const shapes: SceneItem[] = [];
  const diamonds = new Map<string, Box>();
  collectNodes(result.children ?? [], placed, groups, shapes, diamonds, KINDS[doc.kind]);
  const lines: SceneItem[] = [];
  const labels: SceneItem[] = [];
  for (const edge of result.edges ?? []) collectEdge(edge, edges, diamonds, lines, labels, doc);
  const scene = finishScene([...groups, ...lines, ...shapes, ...separateLabels(labels, shapes, lines)], doc.title);
  scene.handles = handles(result.children ?? [], placed, pins);
  return scene;
}

function handles(children: readonly ElkNode[], placed: Map<string, Placed>, pins: Readonly<Record<string, Point>>): Handle[] {
  const result: Handle[] = [];
  const visit = (list: readonly ElkNode[]): void => {
    for (const child of list) {
      const node = placed.get(child.id)?.node;
      if (!node) continue;
      const group = (child.children?.length ?? 0) > 0;
      const descendants: string[] = [];
      const collect = (list: readonly ElkNode[]): void => {
        for (const item of list) {
          descendants.push(item.id);
          collect(item.children ?? []);
        }
      };
      collect(child.children ?? []);
      result.push({
        id: child.id,
        label: node.label ?? node.id,
        x: child.x ?? 0,
        y: child.y ?? 0,
        width: child.width ?? 0,
        height: group ? groupHeader(placed.get(child.id)!) : (child.height ?? 0),
        group,
        pinned: child.id in pins,
        ...(group ? { descendants, frameHeight: child.height ?? 0 } : {}),
      });
      visit(child.children ?? []);
    }
  };
  visit(children);
  return result;
}

export function visibleGraph(doc: Document, context: GraphContext): { nodes: Node[]; edges: Edge[] } {
  const byId = new Map<string, Node>();
  for (const node of context.nodes ?? []) byId.set(node.id, node);
  for (const node of doc.nodes) byId.set(node.id, node);
  const all = [...byId.values()];
  const children = new Map<string, Node[]>();
  for (const node of all) {
    if (node.parent === undefined) continue;
    children.set(node.parent, [...(children.get(node.parent) ?? []), node]);
  }
  const withDescendants = (ids: readonly string[]): Set<string> => {
    const result = new Set<string>();
    const visit = (id: string): void => {
      if (result.has(id) || !byId.has(id)) return;
      result.add(id);
      for (const child of children.get(id) ?? []) visit(child.id);
    };
    ids.forEach(visit);
    return result;
  };
  const shown = doc.view?.show ? withDescendants(doc.view.show) : new Set(byId.keys());
  for (const id of withDescendants(doc.view?.hide ?? [])) shown.delete(id);
  for (const id of [...shown]) {
    let parent = byId.get(id)?.parent;
    while (parent !== undefined && !shown.has(parent)) {
      shown.add(parent);
      parent = byId.get(parent)?.parent;
    }
  }
  const nodes = all.filter((node) => shown.has(node.id));
  const edges = [...(context.edges ?? []), ...doc.edges].filter((edge) => shown.has(edge.from) && shown.has(edge.to));
  return { nodes, edges };
}

function rootOptions(direction: Direction): Record<string, string> {
  return {
    "elk.algorithm": "layered",
    "elk.direction": ELK_DIRECTION[direction],
    "elk.hierarchyHandling": "INCLUDE_CHILDREN",
    "elk.edgeRouting": "ORTHOGONAL",
    "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
    "elk.layered.spacing.nodeNodeBetweenLayers": "56",
    "elk.spacing.nodeNode": "36",
    "elk.spacing.edgeNode": "18",
    "elk.spacing.edgeEdge": "14",
    "elk.spacing.edgeLabel": "4",
    "elk.edgeLabels.placement": "CENTER",
    "org.eclipse.elk.json.edgeCoords": "ROOT",
    "org.eclipse.elk.json.shapeCoords": "ROOT",
  };
}

function elkChildren(parent: string | undefined, nodes: readonly Node[], placed: Map<string, Placed>, spec: KindSpec): ElkNode[] {
  return nodes
    .filter((node) => node.parent === parent)
    .map((node) => {
      const hasChildren = nodes.some((other) => other.parent === node.id);
      if (node.type === "group" || (hasChildren && isContainer(spec.kind, node.type))) {
        return {
          id: node.id,
          layoutOptions: {
            "elk.padding": `[top=${groupHeader(placed.get(node.id)!) + 6},left=${GROUP_PAD},bottom=${GROUP_PAD},right=${GROUP_PAD}]`,
            "elk.nodeSize.constraints":"MINIMUM_SIZE",
            "elk.nodeSize.minimum":`(${Math.ceil(widestLine(placed.get(node.id)!.lines,FONT,"semibold")+GROUP_PAD*2)},${groupHeader(placed.get(node.id)!)+GROUP_PAD*2})`,
          },
          children: elkChildren(node.id, nodes, placed, spec),
        };
      }
      return { id: node.id, ...sizeOf(placed.get(node.id)!, spec) };
    });
}

function sizeOf(entry: Placed, spec: KindSpec): { width: number; height: number } {
  if (isRecordType(entry.node.type)) return recordSize(entry.node);
  if (spec.nodeStyle === "c4" && entry.node.type !== "boundary") return c4Size(entry.node);
  if (entry.node.type === "initial" || entry.node.type === "final") return { width: PSEUDO_SIZE, height: PSEUDO_SIZE };
  if (entry.node.type === "choice") return { width: CHOICE_SIZE, height: CHOICE_SIZE };
  return nodeSize(entry);
}

function nodeLines(node: Node): string[] {
  const captionTypes = new Set(["environment","host","instance","subnet","device","port"]);
  const extras = captionTypes.has(node.type) ? [node.attrs.ref ? `instance of ${node.attrs.ref}` : undefined,node.attrs.tech,node.attrs.address,node.attrs.protocol].filter(Boolean) : [];
  const text = [node.label ?? node.id,...extras].join("\n");
  const max = node.type === "decision" ? DECISION_MAX_TEXT : NODE_MAX_TEXT;
  return wrapText(text, FONT, max, node.type === "group" ? "semibold" : "regular");
}

type IconLayout = { icon: IconSpec; caption: string | undefined };

function iconLayout(node: Node): IconLayout | undefined {
  const icon = iconSpec(node.icon);
  if (!icon || !ICON_SHAPES.has(SHAPE_FOR_TYPE[node.type])) return undefined;
  const label = (node.label ?? node.id).toLowerCase();
  const caption = label === icon.title.toLowerCase() ? undefined : icon.title;
  return { icon, caption };
}

function shapeExtras(shape: ShapeKind): { top: number; right: number } {
  return {
    top: (shape === "person" ? PERSON_GLYPH : 0) + (shape === "cylinder" ? CYLINDER_RIM : 0),
    right: shape === "queue" ? QUEUE_RIM : 0,
  };
}

function iconNodeSize(entry: Placed, layout: IconLayout): { width: number; height: number } {
  const extras = shapeExtras(SHAPE_FOR_TYPE[entry.node.type]);
  const captionWidth = layout.caption === undefined ? 0 : widestLine([layout.caption], CAPTION_FONT);
  const textWidth = Math.max(widestLine(entry.lines, FONT), captionWidth);
  const textHeight = entry.lines.length * LINE + (layout.caption === undefined ? 0 : CAPTION_LINE);
  return {
    width: ICON_PAD + ICON_SIZE + ICON_GAP + textWidth + NODE_PAD_X + extras.right,
    height: Math.max(ICON_NODE_MIN_HEIGHT, textHeight + ICON_PAD * 2, ICON_SIZE + ICON_PAD * 2) + extras.top,
  };
}

function iconNodeItems(entry: Placed, layout: IconLayout, box: Box): SceneItem[] {
  const shape = SHAPE_FOR_TYPE[entry.node.type];
  const extras = shapeExtras(shape);
  const middle = box.y + extras.top + (box.height - extras.top) / 2;
  const textHeight = entry.lines.length * LINE + (layout.caption === undefined ? 0 : CAPTION_LINE);
  const textLeft = box.x + ICON_PAD + ICON_SIZE + ICON_GAP;
  const top = middle - textHeight / 2;
  const items: SceneItem[] = [
    { kind: "shape", role: "node", shape, x: box.x, y: box.y, width: box.width, height: box.height },
    { kind: "shape", role: "icon", shape: "icon", x: box.x + ICON_PAD, y: middle - ICON_SIZE / 2, width: ICON_SIZE, height: ICON_SIZE, variant: `icon-${layout.icon.provider}`, glyph: layout.icon.glyph },
    textBlock("node-label", textLeft, top, entry.lines, "start", FONT),
  ];
  if (layout.caption !== undefined) items.push(textBlock("node-caption", textLeft, top + entry.lines.length * LINE, [layout.caption], "start", CAPTION_FONT));
  return items;
}

function nodeSize({ node, lines }: Placed): { width: number; height: number } {
  const icon = iconLayout(node);
  if (icon) return iconNodeSize({ node, lines }, icon);
  const textWidth = widestLine(lines, FONT);
  const textHeight = lines.length * LINE;
  const shape = SHAPE_FOR_TYPE[node.type];
  if (shape === "decision") {
    return { width: Math.max(140, textWidth * 1.5 + 32), height: Math.max(80, textHeight * 1.6 + 36) };
  }
  let width = Math.max(NODE_MIN_WIDTH, textWidth + NODE_PAD_X * 2);
  let height = Math.max(NODE_MIN_HEIGHT, textHeight + NODE_PAD_Y * 2);
  if (shape === "ellipse") { width *= 1.25; height *= 1.25; }
  if (shape === "person") height += PERSON_GLYPH;
  if (shape === "cylinder") height += CYLINDER_RIM;
  if (shape === "queue") width += QUEUE_RIM;
  return { width, height };
}

function flipsForLayout(doc: Document, edge: Edge): boolean {
  return KINDS[doc.kind].relations === "uml" && edge.ends?.to === "triangle";
}

function elkEdge(edge: Edge, index: number, flip: boolean): ElkExtendedEdge {
  const [source, target] = flip ? [edge.to, edge.from] : [edge.from, edge.to];
  const result: ElkExtendedEdge = { id: `edge${index}`, sources: [source], targets: [target] };
  if (edge.label !== undefined) {
    const lines = wrapText(edge.label, LABEL_FONT, EDGE_LABEL_MAX_TEXT);
    result.labels = [
      {
        text: lines.join("\n"),
        width: widestLine(lines, LABEL_FONT) + EDGE_LABEL_PAD * 2,
        height: lines.length * LABEL_LINE + EDGE_LABEL_PAD,
      },
    ];
  }
  return result;
}

function collectNodes(
  children: readonly ElkNode[],
  placed: Map<string, Placed>,
  groups: SceneItem[],
  shapes: SceneItem[],
  diamonds: Map<string, Box>,
  spec: KindSpec,
): void {
  for (const child of children) {
    const entry = placed.get(child.id)!;
    const x = child.x ?? 0;
    const y = child.y ?? 0;
    const width = child.width ?? 0;
    const height = child.height ?? 0;
    const shape = SHAPE_FOR_TYPE[entry.node.type];
    if (shape === "group" || (child.children?.length ?? 0) > 0) {
      const containerShape = shape === "group" ? "group" : "state";
      groups.push({ kind: "shape", role: "group", shape: containerShape, x, y, width, height });
      groups.push(textBlock(containerShape === "group" ? "group-label" : "state-label", x + GROUP_PAD, y + 6, entry.lines, "start", FONT, "semibold"));
      collectNodes(child.children ?? [], placed, groups, shapes, diamonds, spec);
      continue;
    }
    if (shape === "record") {
      shapes.push(...recordItems(entry.node, x, y, width, height));
      continue;
    }
    if (spec.nodeStyle === "c4") {
      shapes.push(...c4Items(entry.node, x, y, width, height));
      continue;
    }
    if (shape === "initial" || shape === "final" || shape === "choice") {
      if (shape === "choice") diamonds.set(child.id, { x, y, width, height });
      shapes.push({ kind: "shape", role: "node", shape, x, y, width, height });
      continue;
    }
    if (shape === "decision") diamonds.set(child.id, { x, y, width, height });
    shapes.push(...plainNodeItems(entry, { x, y, width, height }));
  }
}

function plainNodeItems(entry: Placed, box: Box): SceneItem[] {
  const icon = iconLayout(entry.node);
  if (icon) return iconNodeItems(entry, icon, box);
  const shape = SHAPE_FOR_TYPE[entry.node.type];
  const glyph = shape === "person" ? PERSON_GLYPH : 0;
  const rim = shape === "cylinder" ? CYLINDER_RIM : 0;
  const textHeight = entry.lines.length * LINE;
  const top = box.y + glyph + rim + (box.height - glyph - rim - textHeight) / 2;
  return [
    { kind: "shape", role: "node", shape, x: box.x, y: box.y, width: box.width, height: box.height },
    textBlock("node-label", box.x + box.width / 2, top, entry.lines, "middle", FONT),
  ];
}

export function flowNodeSize(node: Node): { width: number; height: number } {
  return nodeSize({ node, lines: nodeLines(node) });
}

export function flowNodeItems(node: Node, box: Box): SceneItem[] {
  return plainNodeItems({ node, lines: nodeLines(node) }, box);
}

function lineEnds(edge: Edge): { start?: EdgeEnd; end?: EdgeEnd } | undefined {
  if (!edge.ends) return undefined;
  const ends: { start?: EdgeEnd; end?: EdgeEnd } = {};
  if (edge.ends.from !== "none") ends.start = edge.ends.from;
  if (edge.ends.to !== "none") ends.end = edge.ends.to;
  return ends;
}

function collectEdge(
  edge: ElkExtendedEdge,
  edges: readonly Edge[],
  diamonds: Map<string, Box>,
  lines: SceneItem[],
  labels: SceneItem[],
  doc: Document,
): void {
  const source = edges[Number(edge.id.slice("edge".length))]!;
  const flip = flipsForLayout(doc, source);
  const ends = lineEnds(source);
  for (const section of edge.sections ?? []) {
    const points: Point[] = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(({ x, y }) => ({ x, y }));
    if (flip) points.reverse();
    const from = diamonds.get(source.from);
    const to = diamonds.get(source.to);
    if (from) points[0] = clipToDiamond(points[0]!, points[1]!, from);
    if (to) points[points.length - 1] = clipToDiamond(points.at(-1)!, points.at(-2)!, to);
    lines.push(ends ? { kind: "line", role: "edge", style: source.style, points, ends, owner: source.id } : { kind: "line", role: "edge", style: source.style, points, owner: source.id });
  }
  const route = lines.at(-1);
  for (const label of edge.labels ?? []) {
    if (!route || route.kind !== "line") continue;
    const text = (label.text ?? "").split("\n");
    const anchor = longestSegmentMidpoint(route.points);
    const top = anchor.y - (text.length * LABEL_LINE) / 2;
    labels.push({ ...textBlock("edge-label", anchor.x, top, text, "middle", LABEL_FONT), halo: true, owner: source.id });
  }
}

const LABEL_NUDGES: readonly Point[] = [
  { x: 0, y: 0 },
  { x: 0, y: -16 },
  { x: 0, y: 16 },
  { x: -28, y: 0 },
  { x: 28, y: 0 },
  { x: 0, y: -32 },
  { x: 0, y: 32 },
  { x: -56, y: 0 },
  { x: 56, y: 0 },
  { x: -28, y: -24 },
  { x: 28, y: 24 },
];

const BOX_ROLES = new Set(["node", "record", "c4", "member"]);

export function separateLabels(labels: readonly SceneItem[], shapes: readonly SceneItem[], lines: readonly SceneItem[] = []): SceneItem[] {
  const boxes = shapes.filter((item) => item.kind === "shape" && BOX_ROLES.has(item.role)).map(itemBounds);
  const routes = lines.filter((item): item is Extract<SceneItem, { kind: "line" }> => item.kind === "line");
  const placed: Bounds[] = [];
  return labels.map((label) => {
    if (label.kind !== "text") return label;
    const bounds = itemBounds(label);
    const anchor = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
    const others = routes.filter((route) => (label.owner !== undefined ? route.owner !== label.owner : !passesNear(route.points, anchor))).map((route) => route.points);
    const clashes = (candidate: Bounds): boolean =>
      [...placed, ...boxes].some((other) => overlapArea(candidate, other) > 1) || others.some((points) => crossesBounds(points, candidate));
    const nudge = LABEL_NUDGES.find((offset) => !clashes(shifted(bounds, offset))) ?? { x: 0, y: 0 };
    placed.push(shifted(bounds, nudge));
    return nudge.x === 0 && nudge.y === 0 ? label : { ...label, x: label.x + nudge.x, y: label.y + nudge.y };
  });
}

function passesNear(points: readonly Point[], target: Point): boolean {
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((target.x - a.x) * (b.x - a.x) + (target.y - a.y) * (b.y - a.y)) / length));
    if (Math.hypot(target.x - (a.x + t * (b.x - a.x)), target.y - (a.y + t * (b.y - a.y))) < 4) return true;
  }
  return false;
}

function crossesBounds(points: readonly Point[], bounds: Bounds): boolean {
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x, b.x);
    const top = Math.min(a.y, b.y);
    const bottom = Math.max(a.y, b.y);
    if (right > bounds.minX + 2 && left < bounds.maxX - 2 && bottom > bounds.minY + 2 && top < bounds.maxY - 2) return true;
  }
  return false;
}

function shifted(bounds: Bounds, by: Point): Bounds {
  return { minX: bounds.minX + by.x, minY: bounds.minY + by.y, maxX: bounds.maxX + by.x, maxY: bounds.maxY + by.y };
}

function overlapArea(a: Bounds, b: Bounds): number {
  const width = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const height = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return width > 0 && height > 0 ? width * height : 0;
}

export function longestSegmentMidpoint(points: readonly Point[]): Point {
  let best = { x: points[0]!.x, y: points[0]!.y };
  let bestLength = -1;
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > bestLength) {
      bestLength = length;
      best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return best;
}

export function clipToDiamond(end: Point, neighbour: Point, box: Box): Point {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const halfWidth = box.width / 2;
  const halfHeight = box.height / 2;
  if (end.x === neighbour.x) {
    const reach = 1 - Math.abs(end.x - cx) / halfWidth;
    if (reach <= 0) return end;
    return { x: end.x, y: cy + Math.sign(end.y - cy) * halfHeight * reach };
  }
  if (end.y === neighbour.y) {
    const reach = 1 - Math.abs(end.y - cy) / halfHeight;
    if (reach <= 0) return end;
    return { x: cx + Math.sign(end.x - cx) * halfWidth * reach, y: end.y };
  }
  return end;
}
