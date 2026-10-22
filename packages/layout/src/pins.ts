import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api.js";
import { routeAround, routeHits } from "./router.ts";
import type { Point } from "./scene.ts";

export type Pin = { x: number; y: number };

export type GroupPadding = { top: number; side: number };

type Box = { x: number; y: number; width: number; height: number };

function boxOf(node: ElkNode): Box {
  return { x: node.x ?? 0, y: node.y ?? 0, width: node.width ?? 0, height: node.height ?? 0 };
}

function index(children: readonly ElkNode[], parent: ElkNode | undefined, nodes: Map<string, ElkNode>, parents: Map<string, ElkNode>, depth: Map<string, number>, level: number): void {
  for (const child of children) {
    nodes.set(child.id, child);
    depth.set(child.id, level);
    if (parent) parents.set(child.id, parent);
    index(child.children ?? [], child, nodes, parents, depth, level + 1);
  }
}

type Delta = { x: number; y: number };

function shift(node: ElkNode, dx: number, dy: number, deltas: Map<string, Delta>): void {
  node.x = (node.x ?? 0) + dx;
  node.y = (node.y ?? 0) + dy;
  const previous = deltas.get(node.id) ?? { x: 0, y: 0 };
  deltas.set(node.id, { x: previous.x + dx, y: previous.y + dy });
  for (const child of node.children ?? []) shift(child, dx, dy, deltas);
}

function translated(edge: ElkExtendedEdge, delta: Delta): void {
  const move = (point: Point): Point => ({ x: point.x + delta.x, y: point.y + delta.y });
  edge.sections = (edge.sections ?? []).map((section) => ({
    ...section,
    startPoint: move(section.startPoint),
    endPoint: move(section.endPoint),
    bendPoints: (section.bendPoints ?? []).map(move),
  }));
}

export function applyPins(root: ElkNode, pins: Readonly<Record<string, Pin>>, padding: GroupPadding): Set<string> {
  const nodes = new Map<string, ElkNode>();
  const parents = new Map<string, ElkNode>();
  const depth = new Map<string, number>();
  index(root.children ?? [], undefined, nodes, parents, depth, 0);
  const deltas = new Map<string, Delta>();
  const pinned = Object.keys(pins)
    .filter((id) => nodes.has(id))
    .sort((a, b) => depth.get(a)! - depth.get(b)!);
  for (const id of pinned) {
    const node = nodes.get(id)!;
    const pin = pins[id]!;
    shift(node, pin.x - (node.x ?? 0), pin.y - (node.y ?? 0), deltas);
  }
  makeRoom(nodes, deltas, new Set(pinned));
  const moved = new Set(deltas.keys());
  const touched = new Set<ElkNode>();
  for (const id of moved) {
    for (let parent = parents.get(id); parent; parent = parents.get(parent.id)) touched.add(parent);
  }
  for (const group of [...touched].sort((a, b) => depth.get(b.id)! - depth.get(a.id)!)) {
    const children = (group.children ?? []).map(boxOf);
    if (children.length === 0) continue;
    const left = Math.min(...children.map((box) => box.x));
    const top = Math.min(...children.map((box) => box.y));
    const right = Math.max(...children.map((box) => box.x + box.width));
    const bottom = Math.max(...children.map((box) => box.y + box.height));
    group.x = left - padding.side;
    group.y = top - padding.top;
    group.width = right - left + padding.side * 2;
    group.height = bottom - top + padding.top + padding.side;
    moved.add(group.id);
  }
  evictStrangers(nodes, parents, [...touched], deltas, moved);
  const plans: RoutePlan[] = [];
  for (const edge of root.edges ?? []) {
    const source = nodes.get(edge.sources[0] ?? "");
    const target = nodes.get(edge.targets[0] ?? "");
    if (!source || !target || source === target) continue;
    const sourceDelta = deltas.get(source.id) ?? { x: 0, y: 0 };
    const targetDelta = deltas.get(target.id) ?? { x: 0, y: 0 };
    if (sourceDelta.x === targetDelta.x && sourceDelta.y === targetDelta.y) {
      if (sourceDelta.x !== 0 || sourceDelta.y !== 0) translated(edge, sourceDelta);
      continue;
    }
    plans.push({ edge, sourceId: source.id, targetId: target.id, source: boxOf(source), target: boxOf(target), ports: { source: 0.5, target: 0.5 } });
  }
  spreadPorts(plans);
  const leaves = [...nodes.values()].filter((node) => (node.children?.length ?? 0) === 0).map(boxOf);
  for (const plan of plans) rerouted(plan.edge, avoidingRoute(plan, leaves));
  return moved;
}

const ROOM_GAP = 56;

function makeRoom(nodes: Map<string, ElkNode>, deltas: Map<string, Delta>, pinned: ReadonlySet<string>): void {
  const leaves = [...nodes.values()].filter((node) => (node.children?.length ?? 0) === 0);
  const fixed = leaves.filter((node) => deltas.has(node.id));
  if (fixed.length === 0) return;
  const free = leaves.filter((node) => !deltas.has(node.id) && !pinned.has(node.id));
  for (const node of free) {
    for (let attempt = 0; attempt < leaves.length; attempt++) {
      const box = boxOf(node);
      const clash = leaves.find((other) => other !== node && (deltas.has(other.id) || attempt > 0) && overlaps(box, boxOf(other), ROOM_GAP / 2));
      if (!clash) break;
      shift(node, 0, (clash.y ?? 0) + (clash.height ?? 0) + ROOM_GAP - (node.y ?? 0), deltas);
    }
  }
}

function evictStrangers(nodes: Map<string, ElkNode>, parents: Map<string, ElkNode>, groups: readonly ElkNode[], deltas: Map<string, Delta>, moved: Set<string>): void {
  const isInside = (node: ElkNode, group: ElkNode): boolean => {
    for (let parent = parents.get(node.id); parent; parent = parents.get(parent.id)) if (parent === group) return true;
    return false;
  };
  const isAncestor = (group: ElkNode, node: ElkNode): boolean => isInside(group, node);
  for (const group of groups) {
    const frame = boxOf(group);
    for (const node of nodes.values()) {
      if (node === group || isInside(node, group) || isAncestor(group, node) || (node.children?.length ?? 0) > 0) continue;
      if (!overlaps(boxOf(node), frame, 0)) continue;
      shift(node, 0, frame.y + frame.height + ROOM_GAP - (node.y ?? 0), deltas);
      moved.add(node.id);
    }
  }
}

function contains(outer: Box, inner: Box): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

function same(a: Box, b: Box): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function avoidingRoute(plan: RoutePlan, leaves: readonly Box[]): Point[] {
  const simple = orthogonalRoute(plan.source, plan.target, plan.ports);
  const obstacles = leaves.filter((box) => !same(box, plan.source) && !same(box, plan.target) && !contains(plan.source, box) && !contains(plan.target, box));
  if (!routeHits(simple, obstacles)) return simple;
  const way = direction(plan.source, plan.target);
  return routeAround(simple[0]!, way.sourceSide, simple.at(-1)!, way.targetSide, [plan.source, plan.target, ...obstacles]) ?? simple;
}

const RANK_GAP = 24;

export function rankPins(root: ElkNode, ranks: readonly (readonly string[])[], axis: "x" | "y", pins: Readonly<Record<string, Pin>>): Record<string, Pin> {
  const nodes = new Map<string, ElkNode>();
  index(root.children ?? [], undefined, nodes, new Map(), new Map(), 0);
  const placed = new Map<string, Box>();
  for (const [id, node] of nodes) {
    if ((node.children?.length ?? 0) > 0) continue;
    const box = boxOf(node);
    const pin = pins[id];
    placed.set(id, pin ? { ...box, x: pin.x, y: pin.y } : box);
  }
  const result: Record<string, Pin> = {};
  const cross = axis === "x" ? "y" : "x";
  const size = axis === "x" ? "width" : "height";
  const crossSize = axis === "x" ? "height" : "width";
  for (const rank of ranks) {
    const members = rank.filter((id) => placed.has(id));
    if (members.length < 2) continue;
    const target = Math.max(...members.map((id) => placed.get(id)![axis] + placed.get(id)![size] / 2));
    for (const id of members) {
      if (id in pins) continue;
      const box = { ...placed.get(id)! };
      box[axis] = target - box[size] / 2;
      for (let attempt = 0; attempt < placed.size; attempt++) {
        const clash = [...placed].find(([other, existing]) => other !== id && overlaps(box, existing, RANK_GAP / 2));
        if (!clash) break;
        box[cross] = clash[1][cross] + clash[1][crossSize] + RANK_GAP;
      }
      placed.set(id, box);
      result[id] = { x: Math.round(box.x), y: Math.round(box.y) };
    }
  }
  return result;
}

function overlaps(a: Box, b: Box, gap: number): boolean {
  return a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
}

type Ports = { source: number; target: number; offset?: number };

type RoutePlan = { edge: ElkExtendedEdge; sourceId: string; targetId: string; source: Box; target: Box; ports: Ports };

type Side = "left" | "right" | "top" | "bottom";

type Direction = { horizontal: boolean; straight: boolean; sourceSide: Side; targetSide: Side };

function centre(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function direction(source: Box, target: Box): Direction {
  const from = centre(source);
  const to = centre(target);
  const horizontalGap = Math.max(target.x - (source.x + source.width), source.x - (target.x + target.width));
  const verticalGap = Math.max(target.y - (source.y + source.height), source.y - (target.y + target.height));
  if (horizontalGap >= verticalGap) {
    const overlap = Math.min(source.y + source.height, target.y + target.height) - Math.max(source.y, target.y);
    const rightwards = to.x >= from.x;
    return { horizontal: true, straight: overlap > STRAIGHT_OVERLAP, sourceSide: rightwards ? "right" : "left", targetSide: rightwards ? "left" : "right" };
  }
  const overlap = Math.min(source.x + source.width, target.x + target.width) - Math.max(source.x, target.x);
  const downwards = to.y >= from.y;
  return { horizontal: false, straight: overlap > STRAIGHT_OVERLAP, sourceSide: downwards ? "bottom" : "top", targetSide: downwards ? "top" : "bottom" };
}

const STRAIGHT_OVERLAP = 12;

const PARALLEL_GAP = 14;

function spreadPorts(plans: readonly RoutePlan[]): void {
  const pairs = new Map<string, RoutePlan[]>();
  for (const plan of plans) {
    const key = [plan.sourceId, plan.targetId].sort().join("|");
    pairs.set(key, [...(pairs.get(key) ?? []), plan]);
  }
  for (const group of pairs.values()) {
    if (group.length < 2) continue;
    group.forEach((plan, index) => {
      plan.ports.offset = (index - (group.length - 1) / 2) * PARALLEL_GAP;
    });
  }
  const sides = new Map<string, { plan: RoutePlan; end: keyof Ports; along: number }[]>();
  for (const plan of plans) {
    const way = direction(plan.source, plan.target);
    if (way.straight) continue;
    const ends: [keyof Ports, string, Side, Box][] = [
      ["source", plan.sourceId, way.sourceSide, plan.target],
      ["target", plan.targetId, way.targetSide, plan.source],
    ];
    for (const [end, id, side, other] of ends) {
      const key = `${id}:${side}`;
      const along = way.horizontal ? centre(other).y : centre(other).x;
      sides.set(key, [...(sides.get(key) ?? []), { plan, end, along }]);
    }
  }
  for (const entries of sides.values()) {
    entries.sort((a, b) => a.along - b.along);
    entries.forEach((entry, index) => {
      entry.plan.ports[entry.end] = (index + 1) / (entries.length + 1);
    });
  }
}

function rerouted(edge: ElkExtendedEdge, points: Point[]): void {
  edge.sections = [{ id: `${edge.id}-pinned`, startPoint: points[0]!, endPoint: points.at(-1)!, bendPoints: points.slice(1, -1) }];
}

export function orthogonalRoute(source: Box, target: Box, ports: Ports = { source: 0.5, target: 0.5 }): Point[] {
  const way = direction(source, target);
  if (way.horizontal) {
    const rightwards = way.sourceSide === "right";
    if (way.straight) {
      const top = Math.max(source.y, target.y);
      const y = top + (Math.min(source.y + source.height, target.y + target.height) - top) / 2 + (ports.offset ?? 0);
      return [{ x: rightwards ? source.x + source.width : source.x, y }, { x: rightwards ? target.x : target.x + target.width, y }];
    }
    const start = { x: rightwards ? source.x + source.width : source.x, y: source.y + source.height * ports.source };
    const end = { x: rightwards ? target.x : target.x + target.width, y: target.y + target.height * ports.target };
    const middle = (start.x + end.x) / 2 + (ports.offset ?? 0);
    return [start, { x: middle, y: start.y }, { x: middle, y: end.y }, end];
  }
  const downwards = way.sourceSide === "bottom";
  if (way.straight) {
    const left = Math.max(source.x, target.x);
    const x = left + (Math.min(source.x + source.width, target.x + target.width) - left) / 2 + (ports.offset ?? 0);
    return [{ x, y: downwards ? source.y + source.height : source.y }, { x, y: downwards ? target.y : target.y + target.height }];
  }
  const start = { x: source.x + source.width * ports.source, y: downwards ? source.y + source.height : source.y };
  const end = { x: target.x + target.width * ports.target, y: downwards ? target.y : target.y + target.height };
  const middle = (start.y + end.y) / 2 + (ports.offset ?? 0);
  return [start, { x: start.x, y: middle }, { x: end.x, y: middle }, end];
}
