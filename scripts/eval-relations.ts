import { schedule, visibleGraph } from "@dg/layout";
import type { Document, Edge, EdgeEnd, Node, Step } from "@dg/model";

export type Relation = {
  from: string;
  to: string;
  type?: string;
  label?: string;
  value?: number;
  either?: boolean;
};

export type Graph = { doc: Document; nodes: Node[]; edges: Edge[] };

type Link = { from: string[]; to: string[]; label: string; value?: number | undefined };

const PSEUDO_TEXT: Record<string, string> = { initial: "[*] start", final: "[*] end" };
const QUADRANT_SLOTS: Record<string, (x: number, y: number) => boolean> = {
  topLeft: (x, y) => x < 0.5 && y > 0.5,
  topRight: (x, y) => x > 0.5 && y > 0.5,
  bottomLeft: (x, y) => x < 0.5 && y < 0.5,
  bottomRight: (x, y) => x > 0.5 && y < 0.5,
};

function pattern(text: string): RegExp {
  return new RegExp(text.startsWith("[*]") ? text.replace(/[[\]*]/g, "\\$&") : text, "i");
}

export function textsOf(node: Node): string[] {
  return [PSEUDO_TEXT[node.type] ?? node.label ?? node.id, node.id];
}

function matches(texts: readonly string[], text: string): boolean {
  const regex = pattern(text);
  return texts.some((candidate) => regex.test(candidate));
}

export function flatSteps(steps: readonly Step[]): Step[] {
  return steps.flatMap((step) => (step.kind === "fragment" ? [step, ...step.branches.flatMap((branch) => flatSteps(branch.steps))] : [step]));
}

function fragmentMessages(steps: readonly Step[], type: string, inside = false): Step[] {
  return steps.flatMap((step) => {
    if (step.kind !== "fragment") return inside ? [step] : [];
    const within = inside || step.type === type;
    return step.branches.flatMap((branch) => [...(within && branch.guard ? [{ kind: "note" as const, over: [], text: branch.guard }] : []), ...fragmentMessages(branch.steps, type, within)]);
  });
}

function links(graph: Graph): Link[] {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const texts = (id: string): string[] => {
    const node = byId.get(id);
    return node ? textsOf(node) : [id];
  };
  const result: Link[] = graph.edges.map((edge) => ({ from: texts(edge.from), to: texts(edge.to), label: edge.label ?? "", value: edge.value }));
  for (const step of flatSteps(graph.doc.steps ?? [])) {
    if (step.kind === "message") result.push({ from: texts(step.from), to: texts(step.to), label: step.label ?? "" });
  }
  for (const node of graph.nodes) {
    if (node.parent !== undefined && ["topic", "member"].includes(node.type)) result.push({ from: texts(node.parent), to: textsOf(node), label: "" });
    if (node.type === "event") result.push({ from: [node.attrs.when ?? ""], to: textsOf(node), label: "" });
  }
  return result;
}

function ancestors(graph: Graph, node: Node): Node[] {
  const byId = new Map(graph.nodes.map((item) => [item.id, item]));
  const result: Node[] = [];
  for (let parent = node.parent; parent !== undefined && result.length < 50; parent = byId.get(parent)?.parent) {
    const found = byId.get(parent);
    if (found) result.push(found);
  }
  return result;
}

function endAt(edge: Edge, nodeId: string): EdgeEnd | undefined {
  if (!edge.ends) return undefined;
  return edge.from === nodeId ? edge.ends.from : edge.ends.to;
}

function between(graph: Graph, relation: Relation): { edge: Edge; a: Node; b: Node }[] {
  const as = graph.nodes.filter((node) => matches(textsOf(node), relation.from));
  const bs = graph.nodes.filter((node) => matches(textsOf(node), relation.to));
  const found: { edge: Edge; a: Node; b: Node }[] = [];
  for (const edge of graph.edges) {
    for (const a of as) {
      for (const b of bs) {
        if ((edge.from === a.id && edge.to === b.id) || (edge.from === b.id && edge.to === a.id)) found.push({ edge, a, b });
      }
    }
  }
  return found;
}

export function holds(graph: Graph, relation: Relation): boolean {
  const named = (text: string): Node[] => graph.nodes.filter((node) => matches(textsOf(node), text));
  switch (relation.type ?? "link") {
    case "link":
      return links(graph).some((link) => {
        const forward = matches(link.from, relation.from) && matches(link.to, relation.to);
        const backward = relation.either === true && matches(link.from, relation.to) && matches(link.to, relation.from);
        if (!forward && !backward) return false;
        if (relation.label !== undefined && !pattern(relation.label).test(link.label)) return false;
        return relation.value === undefined || link.value === relation.value;
      });
    case "contains":
      return named(relation.to).some((child) => ancestors(graph, child).some((parent) => matches(textsOf(parent), relation.from)));
    case "nodetype":
      return named(relation.from).some((node) => pattern(relation.to).test(node.type) || (relation.to === "decision" && node.type === "choice"));
    case "icon":
      return named(relation.from).some((node) => (node.icon ?? "").startsWith(relation.to));
    case "attr":
      return named(relation.from).some((node) => Object.values(node.attrs).some((value) => pattern(relation.to).test(value)));
    case "key":
      return named(relation.from).some((node) =>
        (node.fields ?? []).some((field) => pattern(relation.to).test(field.name) && (relation.label === undefined || (field.keys ?? []).includes(relation.label as never))),
      );
    case "pin": {
      const [x, y] = relation.to.split(",").map(Number);
      return named(relation.from).some((node) => {
        const pin = graph.doc.layout?.pins[node.id];
        return pin !== undefined && pin.x === x && pin.y === y;
      });
    }
    case "in": {
      const byId = new Map(graph.nodes.map((node) => [node.id, node]));
      const texts = (id: string): string[] => (byId.has(id) ? textsOf(byId.get(id)!) : [id]);
      return fragmentMessages(graph.doc.steps ?? [], relation.from).some((step) => {
        if (step.kind === "note") return pattern(relation.to).test(step.text);
        if (step.kind !== "message") return false;
        return matches([step.label ?? "", ...texts(step.from), ...texts(step.to)], relation.to);
      });
    }
    case "children":
      return named(relation.from).some((node) => graph.nodes.filter((child) => child.parent === node.id).length >= Number(relation.to));
    case "inherits":
    case "implements":
      return between(graph, relation).some(({ edge, b }) => endAt(edge, b.id) === "triangle" && (relation.type === "implements") === (edge.style === "reply"));
    case "aggregation":
      return between(graph, relation).some(({ edge, a }) => endAt(edge, a.id) === "diamond" || endAt(edge, a.id) === "diamond-filled");
    case "dependency":
      return between(graph, relation).some(({ edge, b }) => edge.style === "reply" && endAt(edge, b.id) === "arrow");
    case "after":
    case "duration": {
      const plan = schedule(graph.doc).items;
      const find = (text: string) => plan.filter((item) => matches([item.label, item.id], text));
      if (relation.type === "duration") return find(relation.from).some((item) => item.end - item.start === Number(relation.to));
      return find(relation.from).some((first) => find(relation.to).some((second) => second.start >= first.end && second.id !== first.id));
    }
    case "quadrant": {
      const slot = Object.keys(QUADRANT_SLOTS).find((key) => pattern(relation.from).test(graph.doc.meta?.[key] ?? "\u0000"));
      if (slot === undefined) return false;
      return named(relation.to).some((node) => node.type === "point" && QUADRANT_SLOTS[slot]!(Number(node.attrs.x), Number(node.attrs.y)));
    }
    case "position": {
      const [wantX, wantY] = relation.to.split(",");
      const side = (value: number, want: string | undefined): boolean => (want === "high" ? value > 0.5 : value < 0.5);
      return named(relation.from).some((node) => node.type === "point" && side(Number(node.attrs.x), wantX) && side(Number(node.attrs.y), wantY));
    }
    case "region": {
      const parts = relation.from.split("&").map((part) => part.trim());
      const sets = new Map(graph.nodes.filter((node) => node.type === "set").map((node) => [node.id, node]));
      return graph.nodes.some((node) => {
        if (node.type !== "overlap" || !pattern(relation.to).test(node.label ?? "")) return false;
        const members = (node.attrs.sets ?? "").split(",").map((id) => sets.get(id)).filter((set): set is Node => set !== undefined);
        if (members.length !== parts.length) return false;
        const used = new Set<string>();
        return parts.every((part) => {
          const match = members.find((set) => !used.has(set.id) && matches(textsOf(set), part));
          if (match) used.add(match.id);
          return match !== undefined;
        });
      });
    }
    default:
      throw new Error(`unknown relation type "${relation.type}"`);
  }
}

export function visibleNodes(graph: Graph, used: { nodes: Node[]; edges: Edge[] }): Node[] {
  return visibleGraph(graph.doc, used).nodes;
}
