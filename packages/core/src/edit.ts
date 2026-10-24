import { ARROWS, matchClassRelation, matchErRelation, parse, print } from "@dg/dsl";
import { ChartSeries, DIRECTIONS, familyIssues, KINDS, NODE_TYPES, isRecordType, nextEdgeId, nodeTypeAllowed, type Direction, type Document, type Edge, type Node, type NodeType, type Step } from "@dg/model";

export type EditOperation =
  | { op: "set_series"; series: import("@dg/model").ChartSeries }
  | { op: "set_direction"; direction: Direction }
  | { op: "add_node"; id: string; type: string; label?: string | undefined; parent?: string | undefined; attrs?: Record<string, string> | undefined }
  | { op: "remove"; id: string }
  | { op: "rename"; id: string; to: string }
  | { op: "set_label"; id: string; label: string }
  | { op: "set_attr"; id: string; key: string; value?: string | undefined }
  | { op: "connect"; from: string; to: string; arrow?: string | undefined; label?: string | undefined }
  | { op: "disconnect"; from: string; to: string }
  | { op: "add_field"; id: string; field: string }
  | { op: "remove_field"; id: string; name: string }
  | { op: "pin"; id: string; x: number; y: number }
  | { op: "unpin"; id?: string | undefined };

export class EditError extends Error {}

const ID = /^[A-Za-z_]\w*$/;
const DEFAULT_ARROW: Record<string, string> = { er: "||--o{", uml: "-->" };

function find(doc: Document, id: string): Node {
  const node = doc.nodes.find((item) => item.id === id);
  if (!node) {
    const known = doc.nodes.map((item) => item.id).slice(0, 40).join(", ");
    throw new EditError(`no node "${id}" in this diagram; known ids: ${known || "none"}`);
  }
  return node;
}

function descendantsEnd(doc: Document, id: string): number {
  const ids = new Set([id]);
  let last = doc.nodes.findIndex((node) => node.id === id);
  doc.nodes.forEach((node, index) => {
    if (node.parent !== undefined && ids.has(node.parent)) {
      ids.add(node.id);
      last = index;
    }
  });
  return last;
}

function mapSteps(steps: Step[], visit: (step: Step) => Step | undefined): Step[] {
  const result: Step[] = [];
  for (const step of steps) {
    if (step.kind === "fragment") {
      result.push({ ...step, branches: step.branches.map((branch) => ({ ...branch, steps: mapSteps(branch.steps, visit) })) });
      continue;
    }
    const next = visit(step);
    if (next) result.push(next);
  }
  return result;
}

function reindexEdges(edges: Edge[]): Edge[] {
  const result: Edge[] = [];
  for (const edge of edges) result.push({ ...edge, id: nextEdgeId(result, edge.from, edge.to) });
  return result;
}

function replaceIn(list: string[] | undefined, from: string, to: string | undefined): string[] | undefined {
  if (!list) return list;
  const next = list.flatMap((item) => (item === from ? (to === undefined ? [] : [to]) : [item]));
  return next;
}

function addNode(doc: Document, operation: Extract<EditOperation, { op: "add_node" }>): void {
  if (!ID.test(operation.id)) throw new EditError(`"${operation.id}" is not a valid id; use letters, digits and _`);
  if (doc.nodes.some((node) => node.id === operation.id)) throw new EditError(`id "${operation.id}" is already used`);
  if (!(NODE_TYPES as readonly string[]).includes(operation.type) || !nodeTypeAllowed(doc.kind, operation.type)) {
    throw new EditError(`"${operation.type}" is not a node type in a ${doc.kind} diagram`);
  }
  const node: Node = { id: operation.id, type: operation.type as NodeType, attrs: { ...(operation.attrs ?? {}) } };
  if (operation.label !== undefined) node.label = operation.label;
  if (isRecordType(operation.type)) {
    node.fields = [];
  }
  if (operation.parent !== undefined) {
    find(doc, operation.parent);
    node.parent = operation.parent;
    doc.nodes.splice(descendantsEnd(doc, operation.parent) + 1, 0, node);
    return;
  }
  doc.nodes.push(node);
}

function remove(doc: Document, id: string): void {
  const node = find(doc, id);
  doc.nodes = doc.nodes
    .filter((item) => item.id !== id)
    .map((item) => {
      const next = { ...item, attrs: { ...item.attrs } };
      if (item.parent === id) {
        if (node.parent === undefined) delete next.parent;
        else next.parent = node.parent;
      }
      if (next.attrs.after) {
        const after = next.attrs.after.split(",").filter((dependency) => dependency !== id);
        if (after.length > 0) next.attrs.after = after.join(",");
        else delete next.attrs.after;
      }
      return next;
    });
  doc.edges = reindexEdges(doc.edges.filter((edge) => edge.from !== id && edge.to !== id));
  if (doc.steps) {
    doc.steps = mapSteps(doc.steps, (step) => {
      if (step.kind === "message") return step.from === id || step.to === id ? undefined : step;
      if (step.kind === "note") {
        const over = step.over.filter((item) => item !== id);
        return over.length > 0 ? { ...step, over } : undefined;
      }
      return step;
    });
  }
  renameReferences(doc, id, undefined);
}

function renameReferences(doc: Document, from: string, to: string | undefined): void {
  if (doc.view) {
    const show = replaceIn(doc.view.show, from, to);
    const hide = replaceIn(doc.view.hide, from, to);
    if (show) doc.view.show = show;
    if (hide) doc.view.hide = hide;
  }
  if (doc.layout) {
    const pin = doc.layout.pins[from];
    delete doc.layout.pins[from];
    if (pin && to !== undefined) doc.layout.pins[to] = pin;
    doc.layout.ranks = doc.layout.ranks.map((rank) => replaceIn(rank, from, to)!).filter((rank) => rank.length >= 2);
  }
}

function rename(doc: Document, id: string, to: string): void {
  find(doc, id);
  if (!ID.test(to)) throw new EditError(`"${to}" is not a valid id; use letters, digits and _`);
  if (doc.nodes.some((node) => node.id === to)) throw new EditError(`id "${to}" is already used`);
  const swap = (value: string): string => (value === id ? to : value);
  doc.nodes = doc.nodes.map((node) => {
    const next: Node = { ...node, id: swap(node.id), attrs: { ...node.attrs } };
    if (node.parent !== undefined) next.parent = swap(node.parent);
    if (next.attrs.after) next.attrs.after = next.attrs.after.split(",").map(swap).join(",");
    if(doc.kind === "git")for(const key of ["branch","parent","merge"])if(next.attrs[key])next.attrs[key]=swap(next.attrs[key]!);
    return next;
  });
  doc.edges = reindexEdges(doc.edges.map((edge) => ({ ...edge, from: swap(edge.from), to: swap(edge.to) })));
  if (doc.steps) {
    doc.steps = mapSteps(doc.steps, (step) => {
      if (step.kind === "message") return { ...step, from: swap(step.from), to: swap(step.to) };
      if (step.kind === "note") return { ...step, over: step.over.map(swap) };
      return step;
    });
  }
  renameReferences(doc, id, to);
}

function connect(doc: Document, operation: Extract<EditOperation, { op: "connect" }>): void {
  const arrow = operation.arrow ?? DEFAULT_ARROW[KINDS[doc.kind].relations] ?? "->";
  const spec = KINDS[doc.kind];
  if (spec.relations === "none") {
    throw new EditError(`a ${spec.name.toLowerCase()} has no connections; set "parent" on add_node or "after" with set_attr instead`);
  }
  if (spec.relations === "er" || spec.relations === "uml") {
    const relation = (spec.relations === "er" ? matchErRelation : matchClassRelation)(`${operation.from} ${arrow} ${operation.to}`);
    if (!relation) throw new EditError(`"${arrow}" is not a ${doc.kind} relation arrow`);
    const edge: Edge = { id: nextEdgeId(doc.edges, operation.from, operation.to), from: operation.from, to: operation.to, style: relation.style, ends: relation.ends };
    if (operation.label !== undefined) edge.label = operation.label;
    doc.edges.push(edge);
    return;
  }
  const style = ARROWS.find((candidate) => candidate.text === arrow)?.style;
  if (!style) throw new EditError(`"${arrow}" is not an arrow; use one of ${ARROWS.map((item) => item.text).join(" ")}`);
  if (spec.syntax === "sequence") {
    const step: Step = { kind: "message", from: operation.from, to: operation.to, style };
    if (operation.label !== undefined) step.label = operation.label;
    doc.steps = [...(doc.steps ?? []), step];
    return;
  }
  const edge: Edge = { id: nextEdgeId(doc.edges, operation.from, operation.to), from: operation.from, to: operation.to, style };
  if (operation.label !== undefined) edge.label = operation.label;
  doc.edges.push(edge);
}

function disconnect(doc: Document, from: string, to: string): void {
  const matches = (item: { from: string; to: string }): boolean => item.from === from && item.to === to;
  let removed = doc.edges.filter(matches).length;
  doc.edges = reindexEdges(doc.edges.filter((edge) => !matches(edge)));
  if (doc.steps) {
    doc.steps = mapSteps(doc.steps, (step) => {
      if (step.kind === "message" && matches(step)) {
        removed++;
        return undefined;
      }
      return step;
    });
  }
  if (removed === 0) throw new EditError(`nothing connects "${from}" to "${to}"`);
}

function addField(doc: Document, id: string, field: string): void {
  const node = find(doc, id);
  if (!node.fields && !isRecordType(node.type)) {
    throw new EditError(`"${id}" is a ${node.type}; only tables and classes have fields`);
  }
  if (node.type !== "table") {
    node.fields = [...(node.fields ?? []), { name: field.trim() }];
    return;
  }
  const parsed = parse(`er\ntable probe {\n  ${field.trim()}\n}`);
  const problem = parsed.diagnostics.find((item) => item.severity === "error");
  if (problem) throw new EditError(`bad column "${field}": ${problem.message}`);
  node.fields = [...(node.fields ?? []), ...(parsed.doc.nodes[0]?.fields ?? [])];
}

function setDirection(doc: Document, direction: string): void {
  const spec = KINDS[doc.kind];
  if (spec.layout !== "layered") {
    throw new EditError(`a ${spec.name.toLowerCase()} is laid out automatically and has no direction; set_direction works on graph and record diagrams`);
  }
  if (!(DIRECTIONS as readonly string[]).includes(direction)) throw new EditError(`direction must be one of ${DIRECTIONS.join(", ")}`);
  doc.view ??= {};
  doc.view.direction = direction as Direction;
}

function pin(doc: Document, id: string, x: number, y: number): void {
  if (KINDS[doc.kind].layout !== "layered") throw new EditError(`a ${KINDS[doc.kind].name.toLowerCase()} is laid out automatically; pins only move nodes in graph diagrams`);
  if (doc.uses.length === 0) find(doc, id);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new EditError("x and y must be numbers");
  doc.layout ??= { pins: {}, ranks: [] };
  doc.layout.pins[id] = { x: Math.round(x), y: Math.round(y) };
}

function unpin(doc: Document, id: string | undefined): void {
  if (!doc.layout) return;
  if (id === undefined) doc.layout.pins = {};
  else delete doc.layout.pins[id];
  if (Object.keys(doc.layout.pins).length === 0 && doc.layout.ranks.length === 0) delete doc.layout;
}

export function applyEdits(doc: Document, operations: readonly EditOperation[]): Document {
  const next: Document = structuredClone(doc);
  operations.forEach((operation, index) => {
    try {
      switch (operation.op) {
        case "set_series": {
          if(next.kind!=="chart"||!next.chart)throw new EditError('set_series requires a chart with a plot');
          const parsed=ChartSeries.safeParse(operation.series);
          if(!parsed.success)throw new EditError('series needs a valid ID and finite data arrays (at most 100 values)');
          const i=next.chart.series.findIndex(s=>s.id===parsed.data.id),old=next.chart.series[i];
          const series={...old,...parsed.data};
          if(parsed.data.values)delete series.points;if(parsed.data.points)delete series.values;
          if(i<0)next.chart.series.push(series);else next.chart.series[i]=series;
          return;
        }
        case "set_direction":
          return setDirection(next, operation.direction);
        case "add_node":
          return addNode(next, operation);
        case "remove":
          return remove(next, operation.id);
        case "rename":
          return rename(next, operation.id, operation.to);
        case "set_label":
          find(next, operation.id).label = operation.label;
          return;
        case "set_attr": {
          const node = find(next, operation.id);
          if (operation.value === undefined) delete node.attrs[operation.key];
          else node.attrs[operation.key] = operation.value;
          return;
        }
        case "connect":
          return connect(next, operation);
        case "disconnect":
          return disconnect(next, operation.from, operation.to);
        case "add_field":
          return addField(next, operation.id, operation.field);
        case "remove_field": {
          const node = find(next, operation.id);
          node.fields = (node.fields ?? []).filter((field) => field.name !== operation.name);
          return;
        }
        case "pin":
          return pin(next, operation.id, operation.x, operation.y);
        case "unpin":
          return unpin(next, operation.id);
      }
    } catch (error) {
      if (error instanceof EditError) throw new EditError(`operation ${index + 1} (${operation.op}): ${error.message}`);
      throw error;
    }
  });
  const issues=familyIssues(next,new Set(),next.uses.length>0);
  if(issues.length)throw new EditError(issues.map(i=>i.message).join("; "));
  return next;
}

export function editSource(source: string, operations: readonly EditOperation[]): string {
  const parsed = parse(source);
  const directionIndex = operations.findIndex((operation) => operation.op === "set_direction");
  const problem = parsed.diagnostics.find((item) => item.severity === "error");
  if (directionIndex >= 0 && problem) {
    throw new EditError(`operation ${directionIndex + 1} (set_direction): the source must parse without errors before its direction can be set: ${problem.message}`);
  }
  return print(applyEdits(parsed.doc, operations));
}
