import { quote } from "@dg/dsl";
import { GraphBuilder, ImportError, Notes, finish, safeId, unquote, type ImportResult } from "./common.ts";

type Statement = { text: string; opens: boolean; closes: boolean; line: number };

type Shape = { path: string[]; label: string | undefined; shape: string | undefined; fields: { name: string; type: string; keys: string[] }[]; line: number };

type Connection = { from: string[]; to: string[]; label: string | undefined; arrow: string; line: number };

const ARROW = /\s*(<->|->|<-|--)\s*/;

function statements(text: string, notes: Notes): Statement[] {
  const result: Statement[] = [];
  let current = "";
  let quoteChar: string | undefined;
  let line = 1;
  let startLine = 1;
  let block: string | undefined;
  const push = (opens: boolean, closes: boolean): void => {
    const trimmed = current.trim();
    if (trimmed !== "" || opens || closes) result.push({ text: trimmed, opens, closes, line: startLine });
    current = "";
    startLine = line;
  };
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (block !== undefined) {
      if (text.startsWith(block, index)) {
        index += block.length - 1;
        block = undefined;
        current += '"markdown"';
      }
      if (char === "\n") line++;
      continue;
    }
    if (quoteChar !== undefined) {
      current += char;
      if (char === "\\" && index + 1 < text.length) {
        current += text[++index];
        continue;
      }
      if (char === quoteChar) quoteChar = undefined;
      continue;
    }
    if (char === "|" && /^\|+[a-z]*\s/.test(text.slice(index, index + 12)) && /:\s*$/.test(current)) {
      const bars = /^\|+/.exec(text.slice(index))![0];
      notes.add(line, "markdown and code blocks are imported as plain text");
      block = bars;
      index += bars.length - 1;
      continue;
    }
    if (char === '"' || char === "'") {
      quoteChar = char;
      current += char;
      continue;
    }
    if (char === "#" && (current === "" || /\s$/.test(current))) {
      while (index < text.length && text[index] !== "\n") index++;
      index--;
      continue;
    }
    if (char === "{") {
      push(true, false);
      continue;
    }
    if (char === "}") {
      push(false, false);
      push(false, true);
      continue;
    }
    if (char === "\n" || char === ";") {
      push(false, false);
      if (char === "\n") {
        line++;
        startLine = line;
      }
      continue;
    }
    current += char;
  }
  push(false, false);
  return result;
}

function splitOutsideQuotes(text: string, pattern: RegExp): string[] {
  const parts: string[] = [];
  let current = "";
  let quoteChar: string | undefined;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoteChar !== undefined) {
      current += char;
      if (char === quoteChar) quoteChar = undefined;
      continue;
    }
    if (char === '"' || char === "'") {
      quoteChar = char;
      current += char;
      continue;
    }
    const match = pattern.exec(text.slice(index));
    if (match && match.index === 0) {
      parts.push(current, match[1] ?? match[0]);
      current = "";
      index += match[0].length - 1;
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function firstColon(text: string): number {
  let quoteChar: string | undefined;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoteChar !== undefined) {
      if (char === quoteChar) quoteChar = undefined;
      continue;
    }
    if (char === '"' || char === "'") quoteChar = char;
    else if (char === ":") return index;
  }
  return -1;
}

function keyPath(text: string): string[] {
  return splitOutsideQuotes(text.trim(), /^\./).filter((_, index) => index % 2 === 0).map((part) => unquote(part));
}

const STYLE_KEYS = new Set(["style", "icon", "near", "tooltip", "link", "width", "height", "class", "classes", "vars", "label.near", "grid-rows", "grid-columns", "grid-gap", "top", "left", "constraint"]);

const CONSTRAINTS: Record<string, string> = { primary_key: "pk", foreign_key: "fk", unique: "uk" };

export function importD2(text: string): ImportResult {
  const notes = new Notes();
  const shapes = new Map<string, Shape>();
  const connections: Connection[] = [];
  let direction: "right" | "down" | undefined;
  let rootShape: string | undefined;
  let title: string | undefined;
  const shape = (path: string[], line: number): Shape => {
    const key = path.join(".");
    for (let depth = 1; depth < path.length; depth++) shape(path.slice(0, depth), line);
    let entry = shapes.get(key);
    if (!entry) {
      entry = { path, label: undefined, shape: undefined, fields: [], line };
      shapes.set(key, entry);
    }
    return entry;
  };
  const scope: { path: string[]; kind: "shape" | "skip" | "table" | "class" | "field"; field?: { keys: string[] } }[] = [];
  const currentPath = (): string[] => {
    const owner = [...scope].reverse().find((item) => item.kind !== "skip");
    return owner?.path ?? [];
  };
  for (const statement of statements(text, notes)) {
    if (statement.closes) {
      scope.pop();
      continue;
    }
    const inside = scope.at(-1);
    const content = statement.text;
    if (inside?.kind === "field") {
      for (const word of content.match(/primary_key|foreign_key|unique/g) ?? []) {
        const key = CONSTRAINTS[word]!;
        if (!inside.field!.keys.includes(key)) inside.field!.keys.push(key);
      }
      if (statement.opens) scope.push({ path: [], kind: "skip" });
      continue;
    }
    if (inside?.kind === "skip") {
      if (statement.opens) scope.push({ path: [], kind: "skip" });
      continue;
    }
    if (inside && (inside.kind === "table" || inside.kind === "class")) {
      const colon = firstColon(content);
      const owner = shapes.get(inside.path.join("."))!;
      if (/^shape\s*:/.test(content)) {
        owner.shape = content.slice(colon + 1).trim();
        if (statement.opens) scope.push({ path: [], kind: "skip" });
        continue;
      }
      if (/^(style|label|icon|near|tooltip|link)(\.|\s*:)/.test(content)) {
        if (/^label\s*:/.test(content)) owner.label = unquote(content.slice(colon + 1));
        if (statement.opens) scope.push({ path: [], kind: "skip" });
        continue;
      }
      const name = unquote(colon < 0 ? content : content.slice(0, colon));
      const type = colon < 0 ? "" : unquote(content.slice(colon + 1));
      const field = { name, type, keys: [] as string[] };
      owner.fields.push(field);
      if (statement.opens) scope.push({ path: [], kind: "field", field });
      continue;
    }
    const parts = splitOutsideQuotes(content, ARROW);
    if (parts.length >= 3) {
      const last = parts.at(-1)!;
      const colon = firstColon(last);
      if (colon >= 0) parts[parts.length - 1] = last.slice(0, colon);
      const label = colon >= 0 ? unquote(last.slice(colon + 1)) || undefined : undefined;
      const base = currentPath();
      for (let index = 0; index + 2 < parts.length; index += 2) {
        const left = keyPath(parts[index]!);
        const right = keyPath(parts[index + 2]!);
        const arrow = parts[index + 1]!;
        const fromPath = [...base, ...left];
        const toPath = [...base, ...right];
        if (left.at(-1)?.startsWith("(") || right.at(-1)?.startsWith("(")) continue;
        connections.push({ from: arrow === "<-" ? toPath : fromPath, to: arrow === "<-" ? fromPath : toPath, label, arrow, line: statement.line });
      }
      if (statement.opens) {
        notes.add(statement.line, "connection styles are not imported");
        scope.push({ path: [], kind: "skip" });
      }
      continue;
    }
    const colon = firstColon(content);
    const keyText = colon < 0 ? content : content.slice(0, colon);
    const value = colon < 0 ? "" : content.slice(colon + 1).trim();
    const path = keyPath(keyText);
    const last = path.at(-1) ?? "";
    if (path.length === 1 && last === "direction") {
      const chosen = unquote(value);
      direction = chosen === "right" || chosen === "left" ? "right" : "down";
      if (chosen === "left" || chosen === "up") notes.add(statement.line, `direction ${chosen} is drawn as ${direction}`);
      continue;
    }
    if (path.length === 1 && last === "title") {
      title = unquote(value) || title;
      if (statement.opens) scope.push({ path: [], kind: "skip" });
      continue;
    }
    if (last === "shape") {
      const ownerPath = [...currentPath(), ...path.slice(0, -1)];
      const shapeName = unquote(value);
      if (ownerPath.length === 0) rootShape = shapeName;
      else shape(ownerPath, statement.line).shape = shapeName;
      const top = scope.at(-1);
      if (path.length === 1 && top?.kind === "shape" && (shapeName === "sql_table" || shapeName === "class")) top.kind = shapeName === "sql_table" ? "table" : "class";
      continue;
    }
    if (last === "label" && path.length >= 1) {
      const ownerPath = [...currentPath(), ...path.slice(0, -1)];
      if (ownerPath.length > 0) shape(ownerPath, statement.line).label = unquote(value);
      if (statement.opens) scope.push({ path: [], kind: "skip" });
      continue;
    }
    if (STYLE_KEYS.has(last) || path.includes("style") || last === "*" || last.startsWith("*")) {
      notes.add(statement.line, "styles and layout hints are not imported", content);
      if (statement.opens) scope.push({ path: [], kind: "skip" });
      continue;
    }
    if (path.length === 0 || last === "") {
      notes.add(statement.line, "could not read this line", content);
      continue;
    }
    const fullPath = [...currentPath(), ...path];
    const entry = shape(fullPath, statement.line);
    if (value !== "" && !value.startsWith("|")) entry.label = unquote(value);
    if (statement.opens) scope.push({ path: fullPath, kind: "shape" });
  }
  const isRecord = (path: string[]): boolean =>
    path.some((_, index) => ["sql_table", "class"].includes(shapes.get(path.slice(0, index + 1).join("."))?.shape ?? ""));
  for (const connection of connections) {
    for (const path of [connection.from, connection.to]) if (path.length > 0 && !isRecord(path)) shape(path, connection.line);
  }
  for (const [key, entry] of shapes) {
    if ((entry.shape === "sql_table" || entry.shape === "class") && entry.fields.length === 0) {
      const children = [...shapes.values()].filter((other) => other.path.length === entry.path.length + 1 && other.path.slice(0, -1).join(".") === key);
      for (const child of children) {
        entry.fields.push({ name: child.path.at(-1)!, type: child.label ?? "", keys: [] });
        shapes.delete(child.path.join("."));
      }
    }
  }
  if (rootShape === "sequence_diagram") return finish("sequence", title, sequenceLines(shapes, connections, notes), notes);
  const values = [...shapes.values()];
  if (values.some((entry) => entry.shape === "sql_table")) return finish("er", title, tableLines(values, connections, notes), notes);
  if (values.some((entry) => entry.shape === "class")) return finish("class", title, classLines(values, connections), notes);
  const flow = values.some((entry) => ["diamond", "oval", "circle"].includes(entry.shape ?? ""));
  return finish(flow ? "flow" : "architecture", title, graphLines(values, connections, flow, direction, notes), notes);
}

function idsFor(shapes: Iterable<Shape>): Map<string, string> {
  const result = new Map<string, string>();
  const taken = new Set<string>();
  const list = [...shapes];
  for (const entry of list) {
    let id = safeId(entry.path.at(-1)!);
    if (taken.has(id)) id = safeId(entry.path.join("_"));
    for (let suffix = 2; taken.has(id); suffix++) id = `${safeId(entry.path.join("_"))}_${suffix}`;
    taken.add(id);
    result.set(entry.path.join("."), id);
  }
  return result;
}

function resolve(path: string[], ids: Map<string, string>, shapes: Map<string, Shape> | Shape[]): string | undefined {
  const known = Array.isArray(shapes) ? new Set(shapes.map((entry) => entry.path.join("."))) : new Set(shapes.keys());
  for (let length = path.length; length > 0; length--) {
    const key = path.slice(0, length).join(".");
    if (known.has(key)) return ids.get(key);
  }
  return undefined;
}

const GRAPH_TYPES: Record<string, string> = { cylinder: "store", stored_data: "store", person: "person", c4_person: "person", queue: "queue", cloud: "external" };

function graphLines(shapes: Shape[], connections: Connection[], flow: boolean, direction: "right" | "down" | undefined, notes: Notes): string[] {
  const graph = new GraphBuilder();
  if (direction) graph.direction = direction;
  const ids = idsFor(shapes);
  const keys = new Set(shapes.map((entry) => entry.path.join(".")));
  const parents = new Set(shapes.filter((entry) => entry.path.length > 1).map((entry) => entry.path.slice(0, -1).join(".")));
  const incoming = new Set(connections.map((connection) => connection.to.join(".")));
  const outgoing = new Set(connections.map((connection) => connection.from.join(".")));
  for (const entry of shapes) {
    const key = entry.path.join(".");
    const parentKey = entry.path.slice(0, -1).join(".");
    const parent = keys.has(parentKey) ? ids.get(parentKey) : undefined;
    let type: string;
    if (parents.has(key)) type = "group";
    else if (flow) {
      if (entry.shape === "diamond") type = "decision";
      else if (entry.shape === "oval" || entry.shape === "circle") type = !incoming.has(key) ? "start" : !outgoing.has(key) ? "end" : "step";
      else type = "step";
    } else type = GRAPH_TYPES[entry.shape ?? ""] ?? "service";
    if (entry.shape && !["rectangle", "square", "diamond", "oval", "circle", ...Object.keys(GRAPH_TYPES)].includes(entry.shape) && !parents.has(key)) {
      notes.add(entry.line, `shape ${entry.shape} is drawn as a ${type}`);
    }
    graph.node(ids.get(key)!, type, entry.label ?? entry.path.at(-1), parent);
  }
  for (const connection of connections) {
    const from = resolve(connection.from, ids, shapes);
    const to = resolve(connection.to, ids, shapes);
    if (!from || !to) continue;
    if (connection.arrow === "<->") notes.add(connection.line, "two-way arrows are drawn one way");
    if (connection.arrow === "--") notes.add(connection.line, "lines without arrowheads are drawn as arrows");
    graph.edge(from, to, "->", connection.label);
  }
  return graph.lines();
}

function sequenceLines(shapes: Map<string, Shape>, connections: Connection[], notes: Notes): string[] {
  const out: string[] = [];
  const actors = [...shapes.values()].filter((entry) => entry.path.length === 1);
  const ids = idsFor(actors);
  for (const actor of actors) {
    const type = actor.shape === "person" ? "person" : actor.shape === "cylinder" ? "store" : actor.shape === "queue" ? "queue" : "service";
    const id = ids.get(actor.path.join("."))!;
    out.push(`${type} ${id}${actor.label !== undefined && actor.label !== id ? ` ${quote(actor.label)}` : ""}`);
  }
  if ([...shapes.values()].some((entry) => entry.path.length > 1)) notes.add(undefined, "groups and spans in sequence diagrams are not imported");
  for (const connection of connections) {
    const from = ids.get(connection.from[0]!);
    const to = ids.get(connection.to[0]!);
    if (!from || !to) continue;
    out.push(`${from} ${connection.arrow === "--" ? "-->" : "->"} ${to}${connection.label ? `: ${connection.label}` : ""}`);
  }
  return out;
}

function tableLines(shapes: Shape[], connections: Connection[], notes: Notes): string[] {
  const tables = shapes.filter((entry) => entry.shape === "sql_table");
  const ids = idsFor(tables);
  const out: string[] = [];
  for (const table of tables) {
    const id = ids.get(table.path.join("."))!;
    out.push(`table ${id}${table.label !== undefined && table.label !== id ? ` ${quote(table.label)}` : ""} {`);
    for (const field of table.fields) {
      const type = field.type.trim().split(/\s+/)[0] ?? "";
      out.push(`  ${safeId(field.name)}${type ? ` ${type.replace(/[^\w()[\],.]/g, "")}` : ""}${field.keys.length ? ` ${field.keys.join(" ")}` : ""}`);
    }
    out.push("}");
  }
  for (const connection of connections) {
    const from = resolve(connection.from, ids, tables);
    const to = resolve(connection.to, ids, tables);
    if (!from || !to) continue;
    out.push(`${from} }o--|| ${to}${connection.label ? ` ${quote(connection.label)}` : ""}`);
  }
  if (connections.length > 0) notes.add(undefined, "table links are imported as many-to-one");
  return out;
}

function classLines(shapes: Shape[], connections: Connection[]): string[] {
  const classes = shapes.filter((entry) => entry.shape === "class");
  const ids = idsFor(classes);
  const out: string[] = [];
  for (const entry of classes) {
    const id = ids.get(entry.path.join("."))!;
    out.push(`class ${id}${entry.label !== undefined && entry.label !== id ? ` ${quote(entry.label)}` : ""} {`);
    for (const field of entry.fields) out.push(`  ${field.name}${field.type ? `: ${field.type}` : ""}`);
    out.push("}");
  }
  for (const connection of connections) {
    const from = resolve(connection.from, ids, classes);
    const to = resolve(connection.to, ids, classes);
    if (!from || !to) continue;
    out.push(`${from} --> ${to}${connection.label ? ` ${quote(connection.label)}` : ""}`);
  }
  return out;
}

export function looksLikeD2(text: string): boolean {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#"));
  if (lines.length === 0) return false;
  if (/^(graph|flowchart|sequenceDiagram|erDiagram|classDiagram|stateDiagram|mindmap|gantt|timeline|quadrantChart|sankey)/.test(lines[0]!)) return false;
  return lines.some((line) => /^[\w."' -]+\.shape\s*:/.test(line) || /^shape\s*:/.test(line) || /^direction\s*:/.test(line) || /^[\w."' -]+\s*(->|<->|<-|--)\s*[\w."' -]+(\s*:.*)?$/.test(line) || /^[\w."' -]+\s*:\s*[^{]*\{$/.test(line));
}
