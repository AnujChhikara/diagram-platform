import { MermaidError } from "./errors.ts";
import { KINDS, NODE_INFO, type Document, type Edge, type EdgeEnd, type Node, type Step } from "@dg/model";

export type MermaidExport = { mermaid: string; warnings: string[] };

const INDENT = "  ";
const DEFAULT_GANTT_START = "2026-01-01";

function text(value: string): string {
  return value.replace(/"/g, "#quot;").replace(/\n/g, "<br>");
}

function labelOf(node: Node): string {
  return node.label ?? node.id;
}

const FLOW_SHAPE: Record<string, [string, string]> = {
  ellipse: ["([", "])"],
  terminal: ["([", "])"],
  decision: ["{", "}"],
  choice: ["{", "}"],
  cylinder: ["[(", ")]"],
  queue: ["[(", ")]"],
  state: ["(", ")"],
  person: ["[", "]"],
  dashed: ["[/", "/]"],
};

const FLOW_ARROW: Record<string, string> = { sync: "-->", async: "-->", reply: "-.->", fail: "--x" };

function flowchart(doc: Document, warnings: string[]): string[] {
  const spec = KINDS[doc.kind];
  const direction = (doc.view?.direction ?? spec.direction ?? "down") === "right" ? "LR" : "TD";
  const lines = [`flowchart ${direction}`];
  const tree = spec.syntax === "outline" || spec.layout === "hierarchy";
  const containers = new Set(tree ? [] : doc.nodes.filter((node) => doc.nodes.some((other) => other.parent === node.id)).map((node) => node.id));
  const describe = (node: Node): string => {
    const shape = FLOW_SHAPE[NODE_INFO[node.type].shape] ?? ["[", "]"];
    const extras = [node.attrs.tech ? `[${node.attrs.tech}]` : "", node.attrs.desc ?? "", node.attrs.address ?? "", node.attrs.protocol ?? "", node.attrs.ref ? `instance of ${node.attrs.ref}` : ""].filter(Boolean);
    const label = [labelOf(node), ...extras].join("\n");
    return `${node.id}${shape[0]}"${text(label)}"${shape[1]}`;
  };
  const visit = (parent: string | undefined, depth: number): void => {
    for (const node of doc.nodes.filter((item) => tree || item.parent === parent)) {
      if (node.type === "initial" || node.type === "final") continue;
      const pad = INDENT.repeat(depth);
      if (containers.has(node.id)) {
        lines.push(`${pad}subgraph ${node.id}["${text(labelOf(node))}"]`);
        visit(node.id, depth + 1);
        lines.push(`${pad}end`);
      } else {
        lines.push(`${pad}${describe(node)}`);
      }
    }
  };
  visit(undefined, 1);
  if (tree) {
    for (const node of doc.nodes) if (node.parent !== undefined) lines.push(`${INDENT}${node.parent} --- ${node.id}`);
    return lines;
  }
  for (const edge of doc.edges) {
    const arrow = FLOW_ARROW[edge.style] ?? "-->";
    if (edge.style === "async") warnings.push(`${edge.from} ->> ${edge.to}: Mermaid flowcharts have no async arrow; drawn as -->`);
    lines.push(`${INDENT}${edge.from} ${arrow}${edge.label !== undefined ? `|"${text(edge.label)}"|` : ""} ${edge.to}`);
  }
  return lines;
}

const SEQUENCE_ARROW: Record<string, string> = { sync: "->>", async: "-)", reply: "-->>", fail: "-x" };

function sequence(doc: Document): string[] {
  const lines = ["sequenceDiagram"];
  for (const node of doc.nodes.filter((item) => !item.implicit)) {
    lines.push(`${INDENT}${node.type === "person" ? "actor" : "participant"} ${node.id}${node.label !== undefined ? ` as ${node.label}` : ""}`);
  }
  const steps = (list: readonly Step[], depth: number): void => {
    const pad = INDENT.repeat(depth);
    for (const step of list) {
      if (step.kind === "message") lines.push(`${pad}${step.from}${SEQUENCE_ARROW[step.style]}${step.to}: ${step.label ?? ""}`.trimEnd());
      else if (step.kind === "note") lines.push(`${pad}Note over ${step.over.join(",")}: ${step.text}`);
      else {
        step.branches.forEach((branch, index) => {
          const keyword = index === 0 ? step.type : step.type === "par" ? "and" : "else";
          lines.push(`${pad}${keyword}${branch.guard !== undefined ? ` ${branch.guard}` : ""}`);
          steps(branch.steps, depth + 1);
        });
        lines.push(`${pad}end`);
      }
    }
  };
  steps(doc.steps ?? [], 1);
  return lines;
}

const ER_LEFT: Record<string, string> = { one: "||", "zero-or-one": "|o", "zero-or-many": "}o", "one-or-many": "}|" };
const ER_RIGHT: Record<string, string> = { one: "||", "zero-or-one": "o|", "zero-or-many": "o{", "one-or-many": "|{" };

function er(doc: Document, warnings: string[]): string[] {
  const lines = ["erDiagram"];
  for (const node of doc.nodes.filter((item) => item.type === "table")) {
    const name = node.label !== undefined && node.label !== node.id ? `${node.id}["${text(node.label)}"]` : node.id;
    if (!node.fields || node.fields.length === 0) {
      lines.push(`${INDENT}${name}`);
      continue;
    }
    lines.push(`${INDENT}${name} {`);
    for (const field of node.fields) {
      if (field.type === undefined) warnings.push(`${node.id}.${field.name}: Mermaid needs a column type; used "string"`);
      const keys = (field.keys ?? []).filter((key) => key !== "null").map((key) => key.toUpperCase());
      lines.push(`${INDENT}${INDENT}${field.type ?? "string"} ${field.name}${keys.length > 0 ? ` ${keys.join(", ")}` : ""}${field.note !== undefined ? ` "${text(field.note)}"` : ""}`);
    }
    lines.push(`${INDENT}}`);
  }
  for (const edge of doc.edges) {
    const ends = edge.ends ?? { from: "one", to: "one" };
    const line = edge.style === "reply" ? ".." : "--";
    lines.push(`${INDENT}${edge.from} ${ER_LEFT[ends.from] ?? "||"}${line}${ER_RIGHT[ends.to] ?? "||"} ${edge.to} : "${text(edge.label ?? "")}"`);
  }
  return lines;
}

const CLASS_LEFT: Partial<Record<EdgeEnd, string>> = { triangle: "<|", arrow: "<", "diamond-filled": "*", diamond: "o" };
const CLASS_RIGHT: Partial<Record<EdgeEnd, string>> = { triangle: "|>", arrow: ">", "diamond-filled": "*", diamond: "o" };
const STEREOTYPES: Record<string, string> = { interface: "<<interface>>", abstract: "<<abstract>>", enum: "<<enumeration>>" };

function classDiagram(doc: Document): string[] {
  const lines = ["classDiagram"];
  for (const node of doc.nodes.filter((item) => item.type !== "group")) {
    const members = node.fields ?? [];
    const stereotype = STEREOTYPES[node.type];
    if (members.length === 0 && !stereotype) {
      lines.push(`${INDENT}class ${node.id}`);
      continue;
    }
    lines.push(`${INDENT}class ${node.id} {`);
    if (stereotype) lines.push(`${INDENT}${INDENT}${stereotype}`);
    for (const member of members) lines.push(`${INDENT}${INDENT}${member.name}`);
    lines.push(`${INDENT}}`);
  }
  for (const edge of doc.edges) {
    const ends = edge.ends ?? { from: "none", to: "none" };
    const arrow = `${CLASS_LEFT[ends.from] ?? ""}${edge.style === "reply" ? ".." : "--"}${CLASS_RIGHT[ends.to] ?? ""}`;
    lines.push(`${INDENT}${edge.from} ${arrow} ${edge.to}${edge.label !== undefined ? ` : ${edge.label}` : ""}`);
  }
  return lines;
}

function stateDiagram(doc: Document): string[] {
  const lines = ["stateDiagram-v2"];
  const pseudo = new Set(doc.nodes.filter((node) => node.type === "initial" || node.type === "final").map((node) => node.id));
  const endpoint = (id: string): string => (pseudo.has(id) ? "[*]" : id);
  const owner = new Map(doc.nodes.filter((node) => node.implicit && node.parent !== undefined).map((node) => [node.id, node.parent!]));
  const scope = (edge: Edge): string | undefined => owner.get(edge.from) ?? owner.get(edge.to);
  const visit = (parent: string | undefined, depth: number): void => {
    const pad = INDENT.repeat(depth);
    for (const node of doc.nodes.filter((item) => item.parent === parent && !pseudo.has(item.id))) {
      const children = doc.nodes.some((other) => other.parent === node.id);
      if (node.type === "choice") lines.push(`${pad}state ${node.id} <<choice>>`);
      else if (children) {
        lines.push(`${pad}state ${node.label !== undefined ? `"${text(node.label)}" as ` : ""}${node.id} {`);
        visit(node.id, depth + 1);
        lines.push(`${pad}}`);
      } else if (node.label !== undefined) lines.push(`${pad}state "${text(node.label)}" as ${node.id}`);
    }
    for (const edge of doc.edges.filter((item) => scope(item) === parent)) {
      lines.push(`${pad}${endpoint(edge.from)} --> ${endpoint(edge.to)}${edge.label !== undefined ? ` : ${edge.label}` : ""}`);
    }
  };
  visit(undefined, 1);
  return lines;
}

function mindmap(doc: Document): string[] {
  const lines = ["mindmap"];
  const depth = new Map<string, number>();
  for (const node of doc.nodes) {
    const level = node.parent === undefined ? 0 : (depth.get(node.parent) ?? 0) + 1;
    depth.set(node.id, level);
    const label = labelOf(node);
    lines.push(`${INDENT.repeat(level + 1)}${level === 0 ? `root((${label}))` : label}`);
  }
  return lines;
}

function gantt(doc: Document, warnings: string[]): string[] {
  const lines = ["gantt", `${INDENT}dateFormat YYYY-MM-DD`];
  const start = doc.meta?.start;
  let first = true;
  for (const node of doc.nodes) {
    if (node.type === "section") {
      lines.push(`${INDENT}section ${labelOf(node)}`);
      continue;
    }
    const tags = node.type === "milestone" ? ["milestone"] : [];
    let when: string;
    if (node.attrs.on !== undefined) when = node.attrs.on;
    else if (node.attrs.after !== undefined) when = `after ${node.attrs.after.split(",").join(" ")}`;
    else if (first) {
      when = start ?? DEFAULT_GANTT_START;
      if (start === undefined) warnings.push(`Mermaid gantt needs a first date; used ${DEFAULT_GANTT_START}`);
    } else when = "";
    first = false;
    const duration = node.type === "milestone" ? "0d" : (node.attrs.duration ?? "1d");
    const parts = [...tags, node.id, when, duration].filter((part) => part !== "");
    lines.push(`${INDENT}${labelOf(node).replace(/:/g, "#58;")} :${parts.join(", ")}`);
  }
  return lines;
}

function timeline(doc: Document): string[] {
  const lines = ["timeline"];
  for (const node of doc.nodes) {
    if (node.type === "section") lines.push(`${INDENT}section ${labelOf(node)}`);
    else lines.push(`${INDENT}${node.attrs.when ?? ""} : ${labelOf(node)}`);
  }
  return lines;
}

const QUADRANT_NUMBERS: Record<string, string> = { topRight: "quadrant-1", topLeft: "quadrant-2", bottomLeft: "quadrant-3", bottomRight: "quadrant-4" };

function quadrantChart(doc: Document): string[] {
  const meta = doc.meta ?? {};
  const lines = ["quadrantChart"];
  for (const axis of ["x", "y"]) {
    const low = meta[`${axis}Low`];
    const high = meta[`${axis}High`];
    if (low !== undefined) lines.push(`${INDENT}${axis}-axis ${chartText(low)}${high !== undefined ? ` --> ${chartText(high)}` : ""}`);
  }
  for (const [slot, word] of Object.entries(QUADRANT_NUMBERS)) {
    if (meta[slot] !== undefined) lines.push(`${INDENT}${word} ${chartText(meta[slot])}`);
  }
  for (const node of doc.nodes.filter((item) => item.type === "point")) {
    lines.push(`${INDENT}${chartText(labelOf(node))}: [${node.attrs.x ?? 0}, ${node.attrs.y ?? 0}]`);
  }
  return lines;
}

function chartText(value: string): string {
  return /^[\w][\w ]*$/.test(value) ? value : `"${value.replace(/"/g, "'")}"`;
}

function sankey(doc: Document, warnings: string[]): string[] {
  if (doc.meta?.unit !== undefined) warnings.push(`Mermaid Sankey has no unit; "${doc.meta.unit}" is dropped`);
  const names = new Map(doc.nodes.map((node) => [node.id, labelOf(node)]));
  const csv = (value: string): string => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  return ["sankey-beta", "", ...doc.edges.map((edge) => `${csv(names.get(edge.from) ?? edge.from)},${csv(names.get(edge.to) ?? edge.to)},${edge.value ?? 1}`)];
}

function venn(doc: Document): string[] {
  const lines = ["flowchart TD"];
  for (const node of doc.nodes.filter((item) => item.type === "set")) lines.push(`${INDENT}${node.id}(("${text(labelOf(node))}"))`);
  for (const node of doc.nodes.filter((item) => item.type === "overlap")) {
    lines.push(`${INDENT}${node.id}["${text(labelOf(node))}"]`);
    for (const set of (node.attrs.sets ?? "").split(",").filter(Boolean)) lines.push(`${INDENT}${set} --- ${node.id}`);
  }
  return lines;
}

const LOSSY: Partial<Record<Document["kind"], string>> = {
  usecase: "use cases become a generic flowchart; UML include/extend notation is approximate",
  deployment: "deployment hosts/instances become a generic grouped flowchart",
  network: "network devices/interfaces become a generic grouped flowchart",
  dfd: "DFD processes and trust boundaries become a generic flowchart; trust semantics are not preserved",
  tree: "the hierarchy becomes a generic flowchart",
  wbs: "the hierarchy becomes a generic flowchart; computed WBS numbering is not preserved",
  model: "a system model becomes a flowchart",
  architecture: "an architecture view becomes a flowchart; show and hide are applied",
  swimlane: "swimlanes become subgraphs in a flowchart",
  orgchart: "an org chart becomes a top-down flowchart",
  c4: "C4 becomes a flowchart; technology and descriptions are kept in the labels, colours are not",
  venn: "Mermaid has no Venn diagram; it becomes a flowchart linking each region's text to its sets",
};

export function exportMermaid(doc: Document): MermaidExport {
  if(["chart","git","journey","kanban"].includes(doc.kind))throw new MermaidError(`Mermaid export is not supported for ${doc.kind} yet; use SVG, PNG, JSON or .dg to preserve the diagram`);
  const warnings: string[] = [];
  const lossy = LOSSY[doc.kind];
  if (lossy) warnings.push(lossy);
  let body: string[];
  switch (doc.kind) {
    case "sequence":
      body = sequence(doc);
      break;
    case "er":
      body = er(doc, warnings);
      break;
    case "class":
      body = classDiagram(doc);
      break;
    case "state":
      body = stateDiagram(doc);
      break;
    case "mindmap":
      body = mindmap(doc);
      break;
    case "gantt":
      body = gantt(doc, warnings);
      break;
    case "timeline":
      body = timeline(doc);
      break;
    case "quadrant":
      body = quadrantChart(doc);
      break;
    case "sankey":
      body = sankey(doc, warnings);
      break;
    case "venn":
      body = venn(doc);
      break;
    default:
      body = flowchart(doc, warnings);
  }
  if (doc.nodes.some((node) => node.icon !== undefined)) warnings.push("icons have no Mermaid equivalent here; they are dropped");
  if (doc.layout && (Object.keys(doc.layout.pins).length > 0 || doc.layout.ranks.length > 0)) warnings.push("@layout pins and ranks have no Mermaid equivalent");
  const title = doc.title !== undefined ? ["---", `title: ${JSON.stringify(doc.title)}`, "---"] : [];
  return { mermaid: [...title, ...body].join("\n") + "\n", warnings };
}
