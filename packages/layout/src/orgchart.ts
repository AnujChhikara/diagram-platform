import type { ElkNode } from "elkjs/lib/elk-api.js";
import { elk } from "./elk.ts";
import { widestLine, wrapText } from "@dg/fonts";
import type { Document } from "@dg/model";
import { LINE_HEIGHT_RATIO, finishScene, textBlock, type Point, type Scene, type SceneItem } from "./scene.ts";

const NAME_FONT = 14;
const ROLE_FONT = 12;
const PAD_X = 16;
const PAD_Y = 12;
const ACCENT = 4;
const MIN_WIDTH = 150;
const MAX_TEXT = 190;
const TONES = 6;


export function splitMember(label: string): { name: string; role: string | undefined } {
  const comma = label.indexOf(",");
  if (comma < 0) return { name: label.trim(), role: undefined };
  return { name: label.slice(0, comma).trim(), role: label.slice(comma + 1).trim() || undefined };
}

export async function layoutOrgChart(doc: Document): Promise<Scene> {
  const depth = new Map<string, number>();
  const numbering = new Map<string,string>();
  const siblings = new Map<string,number>();
  const entries = doc.nodes.map((node) => {
    const level = node.parent === undefined ? 0 : (depth.get(node.parent) ?? 0) + 1;
    depth.set(node.id, level);
    const parentKey=node.parent??"";
    const index=(siblings.get(parentKey)??0)+1;siblings.set(parentKey,index);
    const number=node.parent?`${numbering.get(node.parent)}.${index}`:String(index);numbering.set(node.id,number);
    const original=node.label??node.id;
    const { name, role } = doc.kind === "orgchart" ? splitMember(original) : {name:doc.kind === "wbs"?`${number} ${original}`:original,role:undefined};
    const nameLines = wrapText(name, NAME_FONT, MAX_TEXT, "semibold");
    const roleLines = role ? wrapText(role, ROLE_FONT, MAX_TEXT) : [];
    const width = Math.max(MIN_WIDTH, widestLine(nameLines, NAME_FONT, "semibold") + PAD_X * 2, widestLine(roleLines, ROLE_FONT) + PAD_X * 2);
    const height = PAD_Y * 2 + ACCENT + nameLines.length * NAME_FONT * LINE_HEIGHT_RATIO + roleLines.length * ROLE_FONT * LINE_HEIGHT_RATIO;
    return { node, level, nameLines, roleLines, width: Math.ceil(width), height: Math.ceil(height) };
  });
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.spacing.nodeNodeBetweenLayers": "40",
      "elk.spacing.nodeNode": "24",
      "elk.layered.mergeEdges": "true",
      "org.eclipse.elk.json.edgeCoords": "ROOT",
    },
    children: entries.map((entry) => ({ id: entry.node.id, width: entry.width, height: entry.height })),
    edges: entries
      .filter((entry) => entry.node.parent !== undefined)
      .map((entry) => ({ id: `report-${entry.node.id}`, sources: [entry.node.parent!], targets: [entry.node.id] })),
  };
  const result = await elk().layout(graph);
  const boxes = new Map((result.children ?? []).map((child) => [child.id, child]));
  const lines: SceneItem[] = [];
  for (const edge of result.edges ?? []) {
    for (const section of edge.sections ?? []) {
      const points: Point[] = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(({ x, y }) => ({ x, y }));
      lines.push({ kind: "line", role: "edge", style: "rule", points });
    }
  }
  const shapes: SceneItem[] = [];
  for (const entry of entries) {
    const box = boxes.get(entry.node.id)!;
    const x = box.x ?? 0;
    const y = box.y ?? 0;
    const tone = entry.level === 0 ? 0 : (entry.level - 1) % TONES;
    shapes.push({ kind: "shape", role: "member", shape: "member", x, y, width: entry.width, height: entry.height, tone, header: ACCENT });
    let top = y + ACCENT + PAD_Y;
    shapes.push(textBlock("member-name", x + entry.width / 2, top, entry.nameLines, "middle", NAME_FONT, "semibold"));
    top += entry.nameLines.length * NAME_FONT * LINE_HEIGHT_RATIO;
    if (entry.roleLines.length > 0) shapes.push(textBlock("member-role", x + entry.width / 2, top, entry.roleLines, "middle", ROLE_FONT));
  }
  return finishScene([...lines, ...shapes], doc.title);
}
