import type { ElkNode } from "elkjs/lib/elk-api.js";
import { elk } from "./elk.ts";
import { measureText, wrapText } from "@dg/fonts";
import type { Document, Edge, Node } from "@dg/model";
import { clipToDiamond, flowNodeItems, flowNodeSize, longestSegmentMidpoint } from "./graph.ts";
import { LINE_HEIGHT_RATIO, finishScene, textBlock, type Point, type Scene, type SceneItem } from "./scene.ts";
import { ROW_GAP, WRAP_WIDTH, wrapRows } from "./wrap.ts";
import { routeAround, routeHits, type Side } from "./router.ts";

const LABEL_FONT = 13;
const LANE_HEADER = 132;
const LANE_PAD_Y = 22;
const LANE_PAD_X = 28;
const STACK_GAP = 22;
const COLUMN_GAP = 64;
const UNASSIGNED = "";
const STUB = 14;
const EMPTY_LANE_HEIGHT = 48;
const CONNECTOR_RADIUS = 10;
const CONNECTOR_FONT = 12;
const CONNECTOR_SPACE = STUB + CONNECTOR_RADIUS * 2;
const CONNECTOR_LABEL_GAP = 6;
const CONNECTOR_PREFIX = "\u0000connector";


type Box = { x: number; y: number; width: number; height: number };

export async function layoutLanes(doc: Document): Promise<Scene> {
  const lanes = doc.nodes.filter((node) => node.type === "lane");
  const steps = doc.nodes.filter((node) => node.type !== "lane");
  const laneOf = (node: Node): string => (node.parent !== undefined && lanes.some((lane) => lane.id === node.parent) ? node.parent : UNASSIGNED);
  const sizes = new Map(steps.map((node) => [node.id, flowNodeSize(node)]));
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.layered.spacing.nodeNodeBetweenLayers": String(COLUMN_GAP),
    },
    children: steps.map((node) => ({ id: node.id, ...sizes.get(node.id)! })),
    edges: doc.edges.map((edge, index) => ({ id: `edge${index}`, sources: [edge.from], targets: [edge.to] })),
  };
  const result = await elk().layout(graph);
  const placed = new Map((result.children ?? []).map((child) => [child.id, child]));

  const laneIds = [...(steps.some((node) => laneOf(node) === UNASSIGNED) ? [UNASSIGNED] : []), ...lanes.map((lane) => lane.id)];
  const columnOf = (node: Node): number => Math.round(placed.get(node.id)?.x ?? 0);
  const columnXs = [...new Set(steps.map(columnOf))].sort((a, b) => a - b);
  const columnWidth = (x: number): number => Math.max(0, ...steps.filter((node) => columnOf(node) === x).map((node) => sizes.get(node.id)!.width));
  const rows = wrapRows(columnXs.map(columnWidth), COLUMN_GAP, WRAP_WIDTH - LANE_HEADER - (LANE_PAD_X + CONNECTOR_SPACE) * 2).map((row) => row.map((index) => columnXs[index]!));
  const rowOfColumn = new Map(rows.flatMap((row, index) => row.map((x) => [x, index] as const)));
  const rowOf = (id: string): number => {
    const node = steps.find((step) => step.id === id);
    return node === undefined ? -1 : (rowOfColumn.get(columnOf(node)) ?? 0);
  };
  const rowWidth = (row: number[]): number => Math.max(...row.map((x) => x + columnWidth(x))) - row[0]!;
  const padLeft = rows.length > 1 ? LANE_PAD_X + CONNECTOR_SPACE : LANE_PAD_X;
  const exitLabels = doc.edges.filter((edge) => edge.label !== undefined && rowOf(edge.from) >= 0 && rowOf(edge.to) >= 0 && rowOf(edge.from) !== rowOf(edge.to)).map((edge) => measureText(edge.label!, LABEL_FONT) + CONNECTOR_LABEL_GAP);
  const padRight = rows.length > 1 ? LANE_PAD_X + CONNECTOR_SPACE + Math.max(0, ...exitLabels) : LANE_PAD_X;
  const contentRight = Math.max(0, ...rows.map(rowWidth)) + LANE_HEADER + padLeft + padRight;
  const boxes = new Map<string, Box>();
  const items: SceneItem[] = [];
  const laneShapes: SceneItem[] = [];
  let top = 0;
  rows.forEach((row, rowIndex) => {
    if (rowIndex > 0) top += ROW_GAP;
    const shift = row[0]!;
    laneIds.forEach((laneId, laneIndex) => {
      const members = steps.filter((node) => laneOf(node) === laneId && row.includes(columnOf(node)));
      const byColumn = new Map<number, Node[]>();
      for (const node of members) byColumn.set(columnOf(node), [...(byColumn.get(columnOf(node)) ?? []), node]);
      for (const stack of byColumn.values()) stack.sort((a, b) => (placed.get(a.id)?.y ?? 0) - (placed.get(b.id)?.y ?? 0));
      const stackHeight = (stack: Node[]): number => stack.reduce((sum, node) => sum + sizes.get(node.id)!.height, 0) + STACK_GAP * (stack.length - 1);
      const height = rows.length > 1 && members.length === 0 ? EMPTY_LANE_HEIGHT : Math.max(72, ...[...byColumn.values()].map(stackHeight)) + LANE_PAD_Y * 2;
      for (const [x, stack] of byColumn) {
        let y = top + (height - stackHeight(stack)) / 2;
        for (const node of stack) {
          const size = sizes.get(node.id)!;
          const box = { x: x - shift + LANE_HEADER + padLeft, y, width: size.width, height: size.height };
          boxes.set(node.id, box);
          items.push(...flowNodeItems(node, box));
          y += size.height + STACK_GAP;
        }
      }
      const lane = lanes.find((item) => item.id === laneId);
      laneShapes.push({ kind: "shape", role: "lane", shape: "lane", x: 0, y: top, width: contentRight, height, header: LANE_HEADER, tone: laneIndex % 2 });
      const label = wrapText(lane?.label ?? lane?.id ?? "", LABEL_FONT, LANE_HEADER - 24, "semibold");
      const labelHeight = label.length * LABEL_FONT * LINE_HEIGHT_RATIO;
      laneShapes.push(textBlock("lane-label", 14, top + (height - labelHeight) / 2, label, "start", LABEL_FONT, "semibold"));
      top += height;
    });
  });

  const lines: SceneItem[] = [];
  const labels: SceneItem[] = [];
  const connectors: SceneItem[] = [];
  const plans: Plan[] = [];
  let connectorCount = 0;
  for (const edge of doc.edges) {
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    if (from === undefined || to === undefined) continue;
    if (rowOf(edge.from) === rowOf(edge.to)) {
      plans.push({ edge, from, to, shape: routeShape(from, to), ports: { from: 0.5, to: 0.5 }, lane: 0 });
      continue;
    }
    connectorCount++;
    const name = `${CONNECTOR_PREFIX}${connectorCount}`;
    const exit = { x: from.x + from.width + STUB, y: from.y + from.height, width: 0, height: 0 };
    const entry = { x: to.x - STUB, y: to.y + to.height, width: 0, height: 0 };
    plans.push({ edge: { ...edge, to: name }, from, to: exit, shape: "forward", ports: { from: 0.5, to: 0.5 }, lane: 0, connector: { number: connectorCount, label: edge.label } });
    plans.push({ edge: { ...edge, from: name, label: undefined }, from: entry, to, shape: "forward", ports: { from: 0.5, to: 0.5 }, lane: 0, connector: { number: connectorCount, label: undefined } });
  }
  spread(plans);
  for (const plan of plans) {
    const { edge, from, to } = plan;
    if (plan.connector !== undefined) {
      const outgoing = edge.to.startsWith(CONNECTOR_PREFIX);
      const y = outgoing ? from.y + from.height * plan.ports.from : to.y + to.height * plan.ports.to;
      const start = outgoing ? from.x + from.width : to.x - STUB;
      const end = outgoing ? from.x + from.width + STUB : to.x;
      const stub = [{ x: start, y }, { x: end, y }];
      const fromNode = steps.find((node) => node.id === edge.from);
      const toNode = steps.find((node) => node.id === edge.to);
      if (outgoing && fromNode?.type === "decision") stub[0] = clipToDiamond({ x: from.x + from.width / 2, y }, stub[1]!, from);
      if (!outgoing && toNode?.type === "decision") stub[1] = clipToDiamond({ x: to.x + to.width / 2, y }, stub[0]!, to);
      lines.push({ kind: "line", role: "edge", style: edge.style, points: stub, owner: edge.id });
      const centre = outgoing ? end + CONNECTOR_RADIUS : start - CONNECTOR_RADIUS;
      connectors.push({ kind: "shape", role: "connector", shape: "connector", x: centre - CONNECTOR_RADIUS, y: y - CONNECTOR_RADIUS, width: CONNECTOR_RADIUS * 2, height: CONNECTOR_RADIUS * 2 });
      connectors.push(textBlock("connector-label", centre, y - (CONNECTOR_FONT * LINE_HEIGHT_RATIO) / 2, [String(plan.connector.number)], "middle", CONNECTOR_FONT, "semibold"));
      if (plan.connector.label !== undefined) {
        const labelTop = y - (LABEL_FONT * LINE_HEIGHT_RATIO) / 2;
        labels.push({ ...textBlock("edge-label", centre + CONNECTOR_RADIUS + CONNECTOR_LABEL_GAP, labelTop, [plan.connector.label], "start", LABEL_FONT), halo: true, owner: edge.id });
      }
      continue;
    }
    let points = route(from, to, plan.shape, plan.ports, plan.lane);
    const others = [...boxes.entries()].filter(([id]) => id !== edge.from && id !== edge.to).map(([, box]) => box);
    if (routeHits(points, others)) {
      const sides = SIDES[plan.shape];
      points = routeAround(points[0]!, sides.from, points.at(-1)!, sides.to, [from, to, ...others]) ?? points;
    }
    const fromNode = steps.find((node) => node.id === edge.from);
    const toNode = steps.find((node) => node.id === edge.to);
    if (fromNode?.type === "decision") points[0] = clipToDiamond(points[0]!, points[1]!, from);
    if (toNode?.type === "decision") points[points.length - 1] = clipToDiamond(points.at(-1)!, points.at(-2)!, to);
    points = points.filter((point, index) => index === 0 || point.x !== points[index - 1]!.x || point.y !== points[index - 1]!.y);
    lines.push({ kind: "line", role: "edge", style: edge.style, points, owner: edge.id });
    if (edge.label !== undefined) {
      const anchor = longestSegmentMidpoint(points);
      labels.push({ ...textBlock("edge-label", anchor.x, anchor.y - (LABEL_FONT * LINE_HEIGHT_RATIO) / 2, [edge.label], "middle", LABEL_FONT), halo: true, owner: edge.id });
    }
  }
  return finishScene([...laneShapes, ...lines, ...connectors, ...items, ...labels], doc.title);
}

type RouteShape = "forward" | "straight-down" | "straight-up" | "around";

type PlanEdge = Pick<Edge, "id" | "from" | "to" | "style"> & { label?: string | undefined };

type Plan = { edge: PlanEdge; from: Box; to: Box; shape: RouteShape; ports: { from: number; to: number }; lane: number; connector?: { number: number; label: string | undefined } };

const SIDES: Record<RouteShape, { from: Side; to: Side }> = {
  forward: { from: "right", to: "left" },
  "straight-down": { from: "bottom", to: "top" },
  "straight-up": { from: "top", to: "bottom" },
  around: { from: "bottom", to: "bottom" },
};

const LANE_STEP = 10;

function routeShape(from: Box, to: Box): RouteShape {
  if (to.x >= from.x + from.width + 8) return "forward";
  if (Math.abs(from.x + from.width / 2 - (to.x + to.width / 2)) < 2) return to.y > from.y ? "straight-down" : "straight-up";
  return "around";
}

function spread(plans: Plan[]): void {
  const groups = new Map<string, { plan: Plan; end: "from" | "to"; along: number }[]>();
  for (const plan of plans) {
    if (plan.shape === "straight-down" || plan.shape === "straight-up") continue;
    const sides = SIDES[plan.shape];
    for (const end of ["from", "to"] as const) {
      const other = end === "from" ? plan.to : plan.from;
      const vertical = sides[end] === "left" || sides[end] === "right";
      const key = `${plan.edge[end]}:${sides[end]}`;
      const along = vertical ? other.y + other.height / 2 : other.x + other.width / 2;
      groups.set(key, [...(groups.get(key) ?? []), { plan, end, along }]);
    }
  }
  for (const entries of groups.values()) {
    entries.sort((a, b) => a.along - b.along);
    entries.forEach((entry, index) => {
      entry.plan.ports[entry.end] = (index + 1) / (entries.length + 1);
      if (entry.end === "to") entry.plan.lane = index - (entries.length - 1) / 2;
    });
  }
}

function route(from: Box, to: Box, shape: RouteShape, ports: { from: number; to: number }, lane: number): Point[] {
  if (shape === "forward") {
    const fromRight = from.x + from.width;
    const fromY = from.y + from.height * ports.from;
    const toY = to.y + to.height * ports.to;
    const turn = fromRight + (to.x - fromRight) / 2 + lane * LANE_STEP;
    return [
      { x: fromRight, y: fromY },
      { x: turn, y: fromY },
      { x: turn, y: toY },
      { x: to.x, y: toY },
    ];
  }
  const fromCenter = from.x + from.width / 2;
  const toCenter = to.x + to.width / 2;
  if (shape === "straight-down") return [{ x: fromCenter, y: from.y + from.height }, { x: toCenter, y: to.y }];
  if (shape === "straight-up") return [{ x: fromCenter, y: from.y }, { x: toCenter, y: to.y + to.height }];
  const fromX = from.x + from.width * ports.from;
  const toX = to.x + to.width * ports.to;
  const below = Math.max(from.y + from.height, to.y + to.height) + 16 + Math.abs(lane) * LANE_STEP;
  return [
    { x: fromX, y: from.y + from.height },
    { x: fromX, y: below },
    { x: toX, y: below },
    { x: toX, y: to.y + to.height },
  ];
}
