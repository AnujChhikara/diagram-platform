import { KINDS, COLOUR_SLOTS, TONE_SLOTS, type Document, type Edge, type Field, type Node, type Step } from "@dg/model";
import { ARROW_FOR_STYLE } from "./lexer.ts";
import { relationArrow } from "./relations.ts";
import { QUADRANT_ORDER, QUADRANT_WORD, needsQuotes } from "./charts.ts";

const INDENT = "  ";
const BARE_IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BARE_VALUE = /^[A-Za-z0-9_./:@+-]+$/;

type Commentable = { comments?: string[] | undefined } | undefined;

function commented(item: Commentable, line: string, pad = ""): string[] {
  return [...(item?.comments ?? []).map((comment) => `${pad}${comment}`), line];
}

export function print(doc: Document): string {
  const preamble = [
    ...(doc.comments?.top ?? []),
    header(doc),
    ...(doc.comments?.head ?? []),
    ...doc.uses.map((path) => `use ${path}`),
    ...viewLines(doc),
    ...metaLines(doc),
    ...colorsLines(doc),
  ];
  const sections = [preamble, ...bodySections(doc), layoutLines(doc), doc.comments?.end ?? []].filter((lines) => lines.length > 0);
  return sections.map((lines) => lines.join("\n")).join("\n\n") + "\n";
}

function bodySections(doc: Document): string[][] {
  const spec = KINDS[doc.kind];
  if (spec.syntax === "plot") return [plotLines(doc)];
  if (spec.syntax === "outline") return [topicLines(doc)];
  if (spec.syntax === "schedule") return ganttSections(doc);
  if (spec.syntax === "events") return eventSections(doc);
  if (spec.syntax === "chart") return quadrantSections(doc);
  if (spec.syntax === "flows") return [flowLines(doc)];
  if (spec.syntax === "sets") return setSections(doc);
  if (spec.syntax === "sequence") return [nodeLines(doc, new Map()), stepLines(doc.steps ?? [], 0)];
  const relations = spec.relations;
  const pseudo = pseudoStates(doc);
  const line = (edge: Edge): string[] =>
    commented(edge, relations === "er" ? relationLine("er", edge) : relations === "uml" ? relationLine("class", edge) : edgeLine(edge, pseudo));
  const scope = edgeScopes(doc);
  const scoped = new Map<string, string[]>();
  const loose: string[] = [];
  for (const edge of doc.edges) {
    const container = scope.get(edge.id);
    if (container === undefined) loose.push(...line(edge));
    else scoped.set(container, [...(scoped.get(container) ?? []), ...line(edge)]);
  }
  return [nodeLines(doc, scoped), loose];
}

function edgeScopes(doc: Document): Map<string, string> {
  const owner = new Map(doc.nodes.filter((node) => node.implicit && node.parent !== undefined).map((node) => [node.id, node.parent!]));
  const scopes = new Map<string, string>();
  for (const edge of doc.edges) {
    const container = owner.get(edge.from) ?? owner.get(edge.to);
    if (container !== undefined) scopes.set(edge.id, container);
  }
  return scopes;
}

function eventSections(doc: Document): string[][] {
  const sections: string[][] = [[]];
  for (const node of doc.nodes) {
    if (node.type === "section") sections.push(commented(node, `section ${node.label ?? ""}`.trimEnd()));
    else sections.at(-1)!.push(...commented(node, `${node.attrs.when ?? ""}: ${node.label ?? ""}`));
  }
  return sections;
}

function pseudoStates(doc: Document): Set<string> {
  return new Set(doc.nodes.filter((node) => node.type === "initial" || node.type === "final").map((node) => node.id));
}

function metaLines(doc: Document): string[] {
  const meta = doc.meta ?? {};
  const lines: string[] = [];
  if (meta.start !== undefined) lines.push(`start ${meta.start}`);
  if (meta.unit !== undefined) lines.push(`unit ${meta.unit}`);
  for (const axis of ["x", "y"]) {
    const low = meta[`${axis}Low`];
    const high = meta[`${axis}High`];
    if (low === undefined && high === undefined) continue;
    lines.push(`${axis}-axis ${low ?? ""}${high === undefined ? "" : ` -> ${high}`}`.trimEnd());
  }
  return lines;
}

const CHART_RESERVED = /^(?:[xy]-axis|top-left|top-right|bottom-left|bottom-right|quadrant-[1-4])(?:\s|$)/;
const FLOW_RESERVED = /->|:|^unit(?:\s|$)/;

function quadrantSections(doc: Document): string[][] {
  const meta = doc.meta ?? {};
  const quadrants = QUADRANT_ORDER.filter((slot) => meta[slot] !== undefined).map((slot) => `${QUADRANT_WORD[slot]} ${meta[slot]}`);
  const points = doc.nodes
    .filter((node) => node.type === "point")
    .flatMap((node) => {
      const label = node.label ?? node.id;
      return commented(node, `${needsQuotes(label, CHART_RESERVED) ? quote(label) : label}: ${node.attrs.x ?? "0"}, ${node.attrs.y ?? "0"}`);
    });
  return [quadrants, points];
}

function flowLines(doc: Document): string[] {
  const names = new Map(doc.nodes.map((node) => [node.id, node.label ?? node.id]));
  const name = (id: string): string => {
    const label = names.get(id) ?? id;
    return needsQuotes(label, FLOW_RESERVED) ? quote(label) : label;
  };
  return doc.edges.flatMap((edge) => commented(edge, `${name(edge.from)} -> ${name(edge.to)}: ${edge.value ?? 1}`));
}

function setSections(doc: Document): string[][] {
  const sets = doc.nodes.filter((node) => node.type === "set" && !node.implicit).flatMap((node) => commented(node, nodeDeclaration(node)));
  const regions = doc.nodes
    .filter((node) => node.type === "overlap")
    .flatMap((node) => {
      const text = node.label ?? "";
      return commented(node, `${(node.attrs.sets ?? "").split(",").join(" & ")}: ${text.startsWith('"') ? quote(text) : text}`);
    });
  return [sets, regions];
}

function relationLine(kind: "er" | "class", edge: Edge): string {
  const ends = edge.ends ?? { from: kind === "er" ? "one" : "none", to: kind === "er" ? "one" : "none" };
  const line = `${edge.from} ${relationArrow(kind, ends, edge.style)} ${edge.to}`;
  return edge.label === undefined ? line : `${line} ${quote(edge.label)}`;
}

function topicLines(doc: Document): string[] {
  const depth = new Map<string, number>();
  return doc.nodes.flatMap((node) => {
    const level = node.parent === undefined ? 0 : (depth.get(node.parent) ?? 0) + 1;
    depth.set(node.id, level);
    const pad = INDENT.repeat(level);
    return commented(node, `${pad}${node.label ?? node.id}`, pad);
  });
}

function ganttSections(doc: Document): string[][] {
  const sections: string[][] = [[]];
  for (const node of doc.nodes) {
    if (node.type === "section") {
      sections.push(commented(node, `section ${node.label ?? ""}`.trimEnd()));
      continue;
    }
    const parts = [node.type, node.id];
    if (node.label !== undefined) parts.push(quote(node.label));
    if (node.attrs.duration !== undefined) parts.push(node.attrs.duration);
    if (node.attrs.after !== undefined) parts.push(`after ${node.attrs.after.split(",").join(", ")}`);
    if (node.attrs.on !== undefined) parts.push(`on ${node.attrs.on}`);
    sections.at(-1)!.push(...commented(node, parts.join(" ")));
  }
  return sections;
}

function fieldLine(field: Field): string {
  const parts = [field.name];
  if (field.type !== undefined) parts.push(field.type);
  if (field.keys) parts.push(...field.keys);
  if (field.note !== undefined) parts.push(quote(field.note));
  return parts.join(" ");
}

export function quote(text: string): string {
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function header(doc: Document): string {
  if (doc.title === undefined) return doc.kind;
  const title = doc.kind === "model" && BARE_IDENT.test(doc.title) ? doc.title : quote(doc.title);
  return `${doc.kind} ${title}`;
}

function viewLines(doc: Document): string[] {
  const view = doc.view;
  if (!view) return [];
  const lines: string[] = [];
  if (view.direction) lines.push(`direction ${view.direction}`);
  if (view.show?.length) lines.push(`show ${view.show.join(", ")}`);
  if (view.hide?.length) lines.push(`hide ${view.hide.join(", ")}`);
  return lines;
}

function colorsLines(doc: Document): string[] {
  const colors = doc.colors;
  if (!colors) return [];
  const lines = ["colors {"];
  const simple = colors as Record<string, string | undefined>;
  const tones = colors as Record<string, { soft?: string; strong: string } | undefined>;
  for (const slot of COLOUR_SLOTS) {
    if (simple[slot] !== undefined) lines.push(`${INDENT}${slot} ${quote(simple[slot]!)}`);
  }
  for (const tone of TONE_SLOTS) {
    const toneSpec = tones[tone];
    if (toneSpec === undefined) continue;
    const parts = [toneSpec.strong];
    if (toneSpec.soft !== undefined) parts.unshift(toneSpec.soft);
    lines.push(`${INDENT}${tone} ${parts.map(quote).join(" ")}`);
  }
  lines.push("}");
  return lines;
}

function nodeLines(doc: Document, scoped: ReadonlyMap<string, string[]>): string[] {
  const declared = doc.nodes.filter((node) => !node.implicit);
  const children = new Map<string | undefined, Node[]>();
  for (const node of declared) {
    const siblings = children.get(node.parent) ?? [];
    siblings.push(node);
    children.set(node.parent, siblings);
  }
  const lines: string[] = [];
  const visit = (node: Node, depth: number): void => {
    const pad = INDENT.repeat(depth);
    const inner = children.get(node.id) ?? [];
    const declaration = nodeDeclaration(node);
    if (node.fields) {
      lines.push(...commented(node, `${pad}${declaration} {`, pad));
      for (const field of node.fields) lines.push(...commented(field, `${pad}${INDENT}${fieldLine(field)}`, `${pad}${INDENT}`));
      lines.push(`${pad}}`);
      return;
    }
    const innerEdges = scoped.get(node.id) ?? [];
    if (inner.length === 0 && innerEdges.length === 0) {
      lines.push(...commented(node, pad + declaration, pad));
      return;
    }
    lines.push(...commented(node, `${pad}${declaration} {`, pad));
    for (const child of inner) visit(child, depth + 1);
    for (const edge of innerEdges) lines.push(`${pad}${INDENT}${edge}`);
    lines.push(`${pad}}`);
  };
  for (const node of children.get(undefined) ?? []) visit(node, 0);
  return lines;
}

function nodeDeclaration(node: Node): string {
  const parts = [node.type, node.id];
  if (node.label !== undefined) parts.push(quote(node.label));
  if (node.icon !== undefined) parts.push(`icon=${value(node.icon)}`);
  for (const key of Object.keys(node.attrs).sort()) parts.push(`${key}=${value(node.attrs[key]!)}`);
  return parts.join(" ");
}

function value(text: string): string {
  return BARE_VALUE.test(text) ? text : quote(text);
}

function edgeLine(edge: Edge, pseudo: ReadonlySet<string>): string {
  const endpoint = (id: string): string => (pseudo.has(id) ? "[*]" : id);
  const line = `${endpoint(edge.from)} ${ARROW_FOR_STYLE[edge.style]} ${endpoint(edge.to)}`;
  return edge.label === undefined ? line : `${line} ${quote(edge.label)}`;
}

function stepLines(steps: readonly Step[], depth: number): string[] {
  const pad = INDENT.repeat(depth);
  const lines: string[] = [];
  for (const step of steps) {
    if (step.kind === "message") {
      const line = `${pad}${step.from} ${ARROW_FOR_STYLE[step.style]} ${step.to}`;
      lines.push(...commented(step, step.label === undefined ? line : `${line}: ${step.label}`, pad));
    } else if (step.kind === "note") {
      lines.push(...commented(step, `${pad}note over ${step.over.join(", ")}: ${step.text}`.trimEnd(), pad));
    } else {
      const separator = step.type === "par" ? "and" : "else";
      step.branches.forEach((branch, index) => {
        const keyword = index === 0 ? step.type : separator;
        const line = `${pad}${keyword}${branch.guard === undefined ? "" : ` ${branch.guard}`}`;
        lines.push(...(index === 0 ? commented(step, line, pad) : [line]));
        lines.push(...stepLines(branch.steps, depth + 1));
      });
      lines.push(`${pad}end`);
    }
  }
  return lines;
}

function layoutLines(doc: Document): string[] {
  const layout = doc.layout;
  if (!layout) return doc.comments?.layout ? ["@layout", ...doc.comments.layout] : [];
  const lines = ["@layout", ...(doc.comments?.layout ?? [])];
  for (const [id, pin] of Object.entries(layout.pins)) lines.push(`pin ${id} ${pin.x} ${pin.y}`);
  for (const rank of layout.ranks) lines.push(`rank same ${rank.join(" ")}`);
  return lines;
}

function plotLines(doc:Document):string[]{
 const chart=doc.chart;if(!chart)return [];
 return [
  `plot ${chart.type}`,
  ...(chart.categories?[`categories ${JSON.stringify(chart.categories)}`]:[]),
  ...(chart.xLabel!==undefined?[`x-axis ${JSON.stringify(chart.xLabel)}`]:[]),
  ...(chart.yLabel!==undefined?[`y-axis ${JSON.stringify(chart.yLabel)}`]:[]),
  ...(chart.unit!==undefined?[`unit ${JSON.stringify(chart.unit)}`]:[]),
  ...chart.series.flatMap(s=>commented(s,`series ${s.id}${s.label!==undefined?' '+quote(s.label):''} ${JSON.stringify(s.points??s.values??[])}`)),
 ];
}
