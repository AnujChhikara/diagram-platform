import { parse, print, quote, type Diagnostic } from "@dg/dsl";

export { exportMermaid, type MermaidExport } from "./export.ts";

export type MermaidImport = { source: string; kind: string; warnings: string[]; diagnostics: Diagnostic[] };

import { MermaidError } from "./errors.ts";
export { MermaidError } from "./errors.ts";

type Line = { text: string; number: number };

type Converter = (lines: Line[], warn: (line: Line, reason: string) => void) => string[];

const ID_SAFE = /[^A-Za-z0-9_]/g;

export function safeId(raw: string): string {
  const cleaned = raw.trim().replace(ID_SAFE, "_").replace(/_+/g, "_");
  if (cleaned === "" || cleaned === "_") return "node";
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `n_${cleaned}`;
}

function unquote(text: string): string {
  const trimmed = text.trim();
  return /^".*"$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed;
}

function lines(text: string): Line[] {
  return text
    .split(/\r?\n/)
    .map((raw, index) => ({ text: raw.replace(/%%.*$/, "").trimEnd(), number: index + 1 }))
    .filter((line) => line.text.trim() !== "");
}

const FLOW_SHAPES: { open: string; close: string; type: string }[] = [
  { open: "([", close: "])", type: "step" },
  { open: "[[", close: "]]", type: "step" },
  { open: "[(", close: ")]", type: "step" },
  { open: "((", close: "))", type: "step" },
  { open: "{{", close: "}}", type: "decision" },
  { open: "[/", close: "/]", type: "step" },
  { open: "[\\", close: "\\]", type: "step" },
  { open: "[", close: "]", type: "step" },
  { open: "(", close: ")", type: "step" },
  { open: "{", close: "}", type: "decision" },
  { open: ">", close: "]", type: "step" },
];

type FlowNode = { id: string; type: string; label?: string };

function flowNode(token: string, nodes: Map<string, FlowNode>): string | undefined {
  const text = token.trim().replace(/:::\w+$/, "");
  const match = /^([A-Za-z0-9_\-.]+)(.*)$/.exec(text);
  if (!match) return undefined;
  const id = safeId(match[1]!);
  const rest = match[2]!.trim();
  const existing = nodes.get(id) ?? { id, type: "step" };
  for (const shape of FLOW_SHAPES) {
    if (rest.startsWith(shape.open) && rest.endsWith(shape.close)) {
      existing.label = unquote(rest.slice(shape.open.length, rest.length - shape.close.length));
      existing.type = shape.type;
      break;
    }
  }
  nodes.set(id, existing);
  return id;
}

const FLOW_LINK = /\s*(?:(<)?(--+|==+|-\.+-?)(>|o|x)?\|([^|]*)\||(<)?--+\s+([^->][^-]*?)\s+--+(>)|(<)?(--+>|==+>|-\.+->|--+|==+|-\.+-|--+x|--+o))\s*/;

const FLOW_DIRECTIONS: Record<string, string> = { TD: "down", TB: "down", BT: "down", LR: "right", RL: "right" };

const convertFlowchart: Converter = (body, warn) => {
  const header = body[0]!.text.trim().split(/\s+/);
  const direction = FLOW_DIRECTIONS[header[1] ?? "TD"] ?? "down";
  const nodes = new Map<string, FlowNode>();
  const edges: string[] = [];
  const membership = new Map<string, string>();
  const groups: { id: string; label: string; parent?: string }[] = [];
  const stack: string[] = [];
  for (const line of body.slice(1)) {
    const text = line.text.trim();
    const subgraph = /^subgraph\s+([^\s[]+)(?:\s*\[(.*)\])?\s*(.*)$/.exec(text);
    if (subgraph) {
      const id = safeId(subgraph[1]!);
      const label = unquote(subgraph[2] ?? subgraph[3] ?? subgraph[1]!) || subgraph[1]!;
      const group: { id: string; label: string; parent?: string } = { id, label };
      if (stack.length > 0) group.parent = stack.at(-1)!;
      groups.push(group);
      stack.push(id);
      continue;
    }
    if (text === "end") {
      stack.pop();
      continue;
    }
    if (/^(classDef|class|style|linkStyle|click|direction)\b/.test(text)) {
      warn(line, "styling, classes and clicks are not imported");
      continue;
    }
    const parts: string[] = [];
    const labels: (string | undefined)[] = [];
    const dotted: boolean[] = [];
    let rest = text;
    for (;;) {
      const match = FLOW_LINK.exec(rest);
      if (!match) {
        parts.push(rest);
        break;
      }
      parts.push(rest.slice(0, match.index));
      labels.push(match[4] ?? match[6]);
      dotted.push(match[0].includes("."));
      rest = rest.slice(match.index + match[0].length);
    }
    const groupsOfIds = parts.map((part) => part.split("&").map((token) => flowNode(token, nodes)));
    if (groupsOfIds.some((ids) => ids.some((id) => id === undefined))) {
      warn(line, "could not read this line");
      continue;
    }
    for (const ids of groupsOfIds) for (const id of ids) if (stack.length > 0 && !membership.has(id!)) membership.set(id!, stack.at(-1)!);
    for (let index = 0; index < groupsOfIds.length - 1; index++) {
      for (const from of groupsOfIds[index]!) {
        for (const to of groupsOfIds[index + 1]!) {
          const arrow = dotted[index] ? "-->" : "->";
          const label = labels[index]?.trim();
          edges.push(`${from} ${arrow} ${to}${label ? ` ${quote(unquote(label))}` : ""}`);
        }
      }
    }
  }
  const declare = (node: FlowNode, depth: number): string => `${"  ".repeat(depth)}${node.type} ${node.id}${node.label !== undefined ? ` ${quote(node.label)}` : ""}`;
  const out = [`direction ${direction}`];
  const emitGroup = (group: { id: string; label: string }, depth: number): void => {
    out.push(`${"  ".repeat(depth)}group ${group.id} ${quote(group.label)} {`);
    for (const child of groups.filter((item) => item.parent === group.id)) emitGroup(child, depth + 1);
    for (const node of nodes.values()) if (membership.get(node.id) === group.id) out.push(declare(node, depth + 1));
    out.push(`${"  ".repeat(depth)}}`);
  };
  for (const group of groups.filter((item) => item.parent === undefined)) emitGroup(group, 0);
  for (const node of nodes.values()) if (!membership.has(node.id)) out.push(declare(node, 0));
  return [...out, ...edges];
};

const SEQUENCE_ARROWS: { mermaid: string; dg: string }[] = [
  { mermaid: "-->>", dg: "-->" },
  { mermaid: "--x", dg: "-x" },
  { mermaid: "--)", dg: "->>" },
  { mermaid: "-->", dg: "-->" },
  { mermaid: "->>", dg: "->" },
  { mermaid: "-x", dg: "-x" },
  { mermaid: "-)", dg: "->>" },
  { mermaid: "->", dg: "->" },
];

const convertSequence: Converter = (body, warn) => {
  const out: string[] = [];
  const blocks: string[] = [];
  for (const line of body.slice(1)) {
    const text = line.text.trim();
    const participant = /^(participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/.exec(text);
    if (participant) {
      out.push(`${participant[1] === "actor" ? "person" : "service"} ${safeId(participant[2]!)}${participant[3] ? ` ${quote(participant[3].trim())}` : ""}`);
      continue;
    }
    const note = /^note\s+(?:over|left of|right of)\s+([^:]+):\s*(.*)$/i.exec(text);
    if (note) {
      out.push(`note over ${note[1]!.split(",").map((id) => safeId(id)).join(", ")}: ${note[2]}`);
      continue;
    }
    const block = /^(alt|opt|loop|par|critical|break|rect)\b\s*(.*)$/.exec(text);
    if (block) {
      if (block[1] === "rect") {
        blocks.push("rect");
        warn(line, "rect highlights are not imported");
        continue;
      }
      const type = block[1] === "critical" || block[1] === "break" ? "opt" : block[1]!;
      if (type !== block[1]) warn(line, `${block[1]} is imported as opt`);
      blocks.push(type);
      out.push(`${"  ".repeat(blocks.filter((item) => item !== "rect").length - 1)}${type}${block[2] ? ` ${block[2]}` : ""}`);
      continue;
    }
    const branch = /^(else|and|option)\b\s*(.*)$/.exec(text);
    if (branch) {
      const depth = blocks.filter((item) => item !== "rect").length - 1;
      out.push(`${"  ".repeat(Math.max(0, depth))}${blocks.at(-1) === "par" ? "and" : "else"}${branch[2] ? ` ${branch[2]}` : ""}`);
      continue;
    }
    if (text === "end") {
      const closed = blocks.pop();
      if (closed !== "rect") out.push(`${"  ".repeat(blocks.filter((item) => item !== "rect").length)}end`);
      continue;
    }
    if (/^(autonumber|activate|deactivate|box|title|links?|create|destroy)\b/.test(text)) {
      warn(line, "not imported");
      continue;
    }
    const arrow = SEQUENCE_ARROWS.find((candidate) => text.includes(candidate.mermaid));
    const message = arrow ? new RegExp(`^(.+?)${arrow.mermaid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([+-]?)(.+?)\\s*:\\s*(.*)$`).exec(text) : null;
    if (arrow && message) {
      const depth = blocks.filter((item) => item !== "rect").length;
      out.push(`${"  ".repeat(depth)}${safeId(message[1]!)} ${arrow.dg} ${safeId(message[3]!)}: ${message[4]}`);
      continue;
    }
    warn(line, "could not read this line");
  }
  return out;
};

const ER_KEYS: Record<string, string> = { PK: "pk", FK: "fk", UK: "uk" };

const convertEr: Converter = (body, warn) => {
  const out: string[] = [];
  const relations: string[] = [];
  let open: string | undefined;
  for (const line of body.slice(1)) {
    const text = line.text.trim();
    if (open) {
      if (text === "}") {
        out.push("}");
        open = undefined;
        continue;
      }
      const field = /^(\S+)\s+(\S+)((?:\s+(?:PK|FK|UK)\s*,?)*)\s*(?:"(.*)")?$/.exec(text);
      if (!field) {
        warn(line, "could not read this attribute");
        continue;
      }
      const keys = (field[3] ?? "").split(/[\s,]+/).filter(Boolean).map((key) => ER_KEYS[key]!).filter(Boolean);
      out.push(`  ${safeId(field[2]!)} ${field[1]}${keys.length > 0 ? ` ${keys.join(" ")}` : ""}${field[4] ? ` ${quote(field[4])}` : ""}`);
      continue;
    }
    const entity = /^([\w-]+)(?:\["?([^"\]]*)"?\])?\s*\{$/.exec(text);
    if (entity) {
      open = safeId(entity[1]!);
      out.push(`table ${open}${entity[2] ? ` ${quote(entity[2])}` : ` ${quote(entity[1]!)}`} {`);
      continue;
    }
    const relation = /^([\w-]+)\s+(\|\||\|o|\}o|\}\||o\||o\{|\|\{)(--|\.\.)(\|\||\|o|\}o|\}\||o\||o\{|\|\{)\s+([\w-]+)\s*:\s*(.*)$/.exec(text);
    if (relation) {
      const left = relation[2]!.replace("o|", "|o").replace("|{", "}|").replace("o{", "}o");
      const right = relation[4]!.replace("|o", "o|").replace("}|", "|{").replace("}o", "o{");
      const label = unquote(relation[6] ?? "");
      relations.push(`${safeId(relation[1]!)} ${left}${relation[3]}${right} ${safeId(relation[5]!)}${label ? ` ${quote(label)}` : ""}`);
      continue;
    }
    if (/^[\w-]+$/.test(text)) {
      out.push(`table ${safeId(text)} ${quote(text)}`);
      continue;
    }
    warn(line, "could not read this line");
  }
  return [...out, ...relations];
};

const CLASS_RELATION = /^(\S+?)\s*(?:"[^"]*"\s*)?(<\|--|--\|>|<\|\.\.|\.\.\|>|\*--|--\*|o--|--o|-->|<--|\.\.>|<\.\.|--|\.\.)\s*(?:"[^"]*"\s*)?(\S+?)\s*(?::\s*(.*))?$/;


const convertClass: Converter = (body, warn) => {
  const declared = new Map<string, { type: string; members: string[] }>();
  const relations: string[] = [];
  const ensure = (raw: string) => {
    const id = safeId(raw.replace(/~.*~/, ""));
    if (!declared.has(id)) declared.set(id, { type: "class", members: [] });
    return { id, entry: declared.get(id)! };
  };
  let open: string | undefined;
  for (const line of body.slice(1)) {
    const text = line.text.trim();
    if (open) {
      if (text === "}") open = undefined;
      else if (/^<<\s*(\w+)\s*>>$/.test(text)) setStereotype(declared.get(open)!, text);
      else declared.get(open)!.members.push(text);
      continue;
    }
    const block = /^class\s+([^\s{]+)\s*(?:\["?[^\]]*"?\])?\s*(\{)?$/.exec(text);
    if (block) {
      const { id } = ensure(block[1]!);
      if (block[2]) open = id;
      continue;
    }
    const annotation = /^<<\s*(\w+)\s*>>\s+(\S+)$/.exec(text);
    if (annotation) {
      setStereotype(ensure(annotation[2]!).entry, `<<${annotation[1]}>>`);
      continue;
    }
    const member = /^(\S+)\s*:\s*(.+)$/.exec(text);
    if (member && !CLASS_RELATION.test(text.replace(/\s*:.*/, ""))) {
      ensure(member[1]!).entry.members.push(member[2]!.trim());
      continue;
    }
    const relation = CLASS_RELATION.exec(text);
    if (relation) {
      const from = ensure(relation[1]!).id;
      const to = ensure(relation[3]!).id;
      const arrow = relation[2]!;
      relations.push(`${from} ${arrow} ${to}${relation[4] ? ` ${quote(relation[4].trim())}` : ""}`);
      continue;
    }
    if (/^(note|direction|style|classDef|cssClass|click|link|callback)\b/.test(text)) {
      warn(line, "not imported");
      continue;
    }
    warn(line, "could not read this line");
  }
  const out: string[] = [];
  for (const [id, entry] of declared) {
    if (entry.members.length === 0) out.push(`${entry.type} ${id}`);
    else out.push(`${entry.type} ${id} {`, ...entry.members.map((member) => `  ${member}`), "}");
  }
  return [...out, ...relations];
};

function setStereotype(entry: { type: string }, text: string): void {
  const name = text.replace(/[<>\s]/g, "").toLowerCase();
  if (name === "interface") entry.type = "interface";
  else if (name === "abstract") entry.type = "abstract";
  else if (name === "enumeration" || name === "enum") entry.type = "enum";
}


const convertState: Converter = (body, warn) => {
  const out: string[] = [];
  let depth = 0;
  const pad = (): string => "  ".repeat(depth);
  for (const line of body.slice(1)) {
    const text = line.text.trim();
    const alias = /^state\s+"([^"]+)"\s+as\s+(\S+)$/.exec(text);
    if (alias) {
      out.push(`${pad()}state ${safeId(alias[2]!)} ${quote(alias[1]!)}`);
      continue;
    }
    const choice = /^state\s+(\S+)\s+<<\s*(choice|fork|join)\s*>>$/.exec(text);
    if (choice) {
      out.push(`${pad()}${choice[2] === "choice" ? "choice" : "state"} ${safeId(choice[1]!)}`);
      if (choice[2] !== "choice") warn(line, `${choice[2]} is imported as a plain state`);
      continue;
    }
    const composite = /^state\s+(?:"([^"]+)"\s+as\s+)?(\S+)\s*\{$/.exec(text);
    if (composite) {
      out.push(`${pad()}state ${safeId(composite[2]!)}${composite[1] ? ` ${quote(composite[1])}` : ""} {`);
      depth++;
      continue;
    }
    if (text === "}") {
      depth = Math.max(0, depth - 1);
      out.push(`${pad()}}`);
      continue;
    }
    const transition = /^(\[\*\]|[\w-]+)\s*-->\s*(\[\*\]|[\w-]+)\s*(?::\s*(.*))?$/.exec(text);
    if (transition) {
      const side = (value: string): string => (value === "[*]" ? "[*]" : safeId(value));
      out.push(`${pad()}${side(transition[1]!)} -> ${side(transition[2]!)}${transition[3] ? ` ${quote(transition[3].trim())}` : ""}`);
      continue;
    }
    const described = /^([\w-]+)\s*:\s*(.+)$/.exec(text);
    if (described) {
      out.push(`${pad()}state ${safeId(described[1]!)} ${quote(described[2]!.trim())}`);
      continue;
    }
    if (/^(direction|note|end note|classDef|class|style|--)\b/.test(text) || text === "--") {
      warn(line, "not imported");
      continue;
    }
    if (/^[\w-]+$/.test(text)) {
      out.push(`${pad()}state ${safeId(text)}`);
      continue;
    }
    warn(line, "could not read this line");
  }
  return out;
};

const MINDMAP_SHAPES = [/^[\w-]*\(\((.*)\)\)$/, /^[\w-]*\)\)(.*)\(\($/, /^[\w-]*\{\{(.*)\}\}$/, /^[\w-]*\[(.*)\]$/, /^[\w-]*\((.*)\)$/, /^[\w-]*\)(.*)\($/];

const convertMindmap: Converter = (body, warn) => {
  const out: string[] = [];
  const indents: number[] = [];
  for (const line of body.slice(1)) {
    const text = line.text.trim();
    if (/^::(icon|class)/.test(text)) {
      warn(line, "icons and classes are not imported");
      continue;
    }
    const indent = line.text.length - line.text.trimStart().length;
    while (indents.length > 0 && indents.at(-1)! >= indent) indents.pop();
    let label = text;
    for (const shape of MINDMAP_SHAPES) {
      const match = shape.exec(text);
      if (match) {
        label = match[1]!;
        break;
      }
    }
    out.push(`${"  ".repeat(indents.length)}${unquote(label).replace(/`/g, "")}`);
    indents.push(indent);
  }
  return out;
};

const GANTT_DURATION = /^(\d+(?:\.\d+)?)([dw])$/;

const convertGantt: Converter = (body, warn) => {
  const out: string[] = [];
  let count = 0;
  for (const line of body.slice(1)) {
    const text = line.text.trim();
    if (/^(dateFormat|axisFormat|tickInterval|todayMarker|excludes|includes|weekday)\b/.test(text)) {
      if (!text.startsWith("dateFormat")) warn(line, "not imported");
      continue;
    }
    const section = /^section\s+(.+)$/.exec(text);
    if (section) {
      out.push(`section ${section[1]!.trim()}`);
      continue;
    }
    const task = /^(.+?)\s*:\s*(.+)$/.exec(text);
    if (!task) {
      warn(line, "could not read this line");
      continue;
    }
    const label = task[1]!.trim();
    const parts = task[2]!.split(",").map((part) => part.trim()).filter((part) => part !== "");
    const milestone = parts.includes("milestone");
    const fields = parts.filter((part) => !["done", "active", "crit", "milestone"].includes(part));
    let id: string | undefined;
    let after: string | undefined;
    let on: string | undefined;
    let duration: string | undefined;
    for (const field of fields) {
      if (/^after\s+/.test(field)) after = field.replace(/^after\s+/, "").split(/\s+/).map(safeId).join(", ");
      else if (/^\d{4}-\d{2}-\d{2}$/.test(field)) {
        if (on === undefined) on = field;
        else warn(line, "end dates are not imported; use a duration");
      } else if (GANTT_DURATION.test(field)) duration = field;
      else if (/^\d+h$/.test(field)) {
        duration = "1d";
        warn(line, "hours are rounded up to one day");
      } else id = safeId(field);
    }
    const itemId = id ?? `task${++count}`;
    const timing = [milestone ? "" : (duration ?? "1d"), after ? `after ${after}` : "", on ? `on ${on}` : ""].filter(Boolean).join(" ");
    if (!milestone && duration === undefined) warn(line, "no duration found; using 1d");
    out.push(`${milestone ? "milestone" : "task"} ${itemId} ${quote(label)}${timing ? ` ${timing}` : ""}`);
  }
  return out;
};

const convertTimeline: Converter = (body, warn) => {
  const out: string[] = [];
  let period: string | undefined;
  for (const line of body.slice(1)) {
    const text = line.text.trim();
    const section = /^section\s+(.+)$/.exec(text);
    if (section) {
      out.push(`section ${section[1]!.trim()}`);
      continue;
    }
    const parts = text.split(/\s+:\s+|\s*:\s+|^:\s*/).map((part) => part.trim());
    if (text.startsWith(":") && period !== undefined) {
      for (const event of parts.filter(Boolean)) out.push(`${period}: ${event}`);
      continue;
    }
    if (parts.length >= 2) {
      period = parts[0]!;
      for (const event of parts.slice(1).filter(Boolean)) out.push(`${period}: ${event}`);
      continue;
    }
    warn(line, "could not read this line");
  }
  return out;
};

const QUADRANT_PASSTHROUGH = /^(?:[xy]-axis|quadrant-[1-4])\s+/;
const QUADRANT_POINT = /^(.+?)(?::::[\w-]+)?\s*:\s*\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\](.*)$/;
const DG_CHART_WORD = /^(?:[xy]-axis|top-left|top-right|bottom-left|bottom-right|quadrant-[1-4])(?:\s|$)/;

const convertQuadrant: Converter = (body, warn) => {
  const out: string[] = [];
  for (const line of body.slice(1)) {
    const text = line.text.trim();
    if (QUADRANT_PASSTHROUGH.test(text)) {
      out.push(text.replace(/\s*-->\s*/, " -> "));
      continue;
    }
    const point = QUADRANT_POINT.exec(text);
    if (point) {
      const label = unquote(point[1]!);
      if (point[4]!.trim() !== "" || text.includes(":::")) warn(line, "point styling is not imported");
      out.push(`${DG_CHART_WORD.test(label) || label.startsWith('"') ? quote(label) : label}: ${Number(point[2])}, ${Number(point[3])}`);
      continue;
    }
    warn(line, /^classDef\b/.test(text) ? "styling is not imported" : "not imported");
  }
  return out;
};

function csvFields(text: string): string[] {
  const fields: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        current += '"';
        index++;
      } else if (char === '"') quoted = false;
      else current += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      fields.push(current.trim());
      current = "";
    } else current += char;
  }
  fields.push(current.trim());
  return fields;
}

function flowName(name: string): string {
  return name === "" || name.startsWith('"') || /->|:/.test(name) || /^unit(?:\s|$)/.test(name) ? quote(name) : name;
}

const convertSankey: Converter = (body, warn) => {
  const out: string[] = [];
  for (const line of body.slice(1)) {
    const fields = csvFields(line.text.trim());
    const amount = Number(fields[2]);
    if (fields.length !== 3 || !(amount > 0)) {
      warn(line, "expected source,target,value");
      continue;
    }
    out.push(`${flowName(fields[0]!)} -> ${flowName(fields[1]!)}: ${amount}`);
  }
  return out;
};

const CONVERTERS: { pattern: RegExp; kind: string; convert: Converter }[] = [
  { pattern: /^(flowchart|graph)\b/, kind: "flow", convert: convertFlowchart },
  { pattern: /^sequenceDiagram\b/, kind: "sequence", convert: convertSequence },
  { pattern: /^erDiagram\b/, kind: "er", convert: convertEr },
  { pattern: /^classDiagram(-v2)?\b/, kind: "class", convert: convertClass },
  { pattern: /^stateDiagram(-v2)?\b/, kind: "state", convert: convertState },
  { pattern: /^mindmap\b/, kind: "mindmap", convert: convertMindmap },
  { pattern: /^gantt\b/, kind: "gantt", convert: convertGantt },
  { pattern: /^timeline\b/, kind: "timeline", convert: convertTimeline },
  { pattern: /^quadrantChart\b/, kind: "quadrant", convert: convertQuadrant },
  { pattern: /^sankey(-beta)?\b/, kind: "sankey", convert: convertSankey },
];

function yamlScalar(raw: string): string {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

export const SUPPORTED_MERMAID = ["flowchart / graph", "sequenceDiagram", "erDiagram", "classDiagram", "stateDiagram-v2", "mindmap", "gantt", "timeline", "quadrantChart", "sankey-beta"];

export function importMermaid(text: string): MermaidImport {
  const all = lines(text.replace(/^```(?:mermaid)?\s*\n?|```\s*$/gm, ""));
  const frontMatter = all[0]?.text.trim() === "---" ? all.findIndex((line, index) => index > 0 && line.text.trim() === "---") : -1;
  let body = frontMatter > 0 ? all.slice(frontMatter + 1) : all;
  const titleLine = all.slice(0, Math.max(0, frontMatter)).find((line) => /^\s*title:/.test(line.text));
  let title = titleLine ? yamlScalar(titleLine.text.replace(/^\s*title:\s*/, "")) : undefined;
  const converter = CONVERTERS.find((candidate) => candidate.pattern.test(body[0]?.text.trim() ?? ""));
  if (!converter) throw new MermaidError(`unsupported Mermaid diagram; supported: ${SUPPORTED_MERMAID.join(", ")}`);
  const titleIndex = body.findIndex((line, index) => index > 0 && /^\s*title\s+/.test(line.text));
  if (titleIndex > 0) {
    title = body[titleIndex]!.text.replace(/^\s*title\s+/, "").trim();
    body = body.filter((_, index) => index !== titleIndex);
  }
  const warnings: string[] = [];
  const warn = (line: Line, reason: string): void => {
    warnings.push(`line ${line.number}: ${reason}: ${line.text.trim()}`);
  };
  const converted = converter.convert(body, warn);
  const draft = [`${converter.kind}${title ? ` ${quote(title)}` : ""}`, ...converted].join("\n") + "\n";
  const parsed = parse(draft);
  const errors = parsed.diagnostics.filter((item) => item.severity === "error");
  const source = errors.length === 0 ? print(parsed.doc) : draft;
  return { source, kind: converter.kind, warnings, diagnostics: parsed.diagnostics };
}
