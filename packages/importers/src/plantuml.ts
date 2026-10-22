import { quote } from "@dg/dsl";
import { GraphBuilder, ImportError, Notes, finish, safeId, unquote, type ImportResult, type Line } from "./common.ts";

type Body = { tag: string; lines: Line[]; title: string | undefined; direction: "right" | undefined };

const IGNORED = /^(skinparam|!|hide\b|show\b|scale\b|header\b|footer\b|legend\b|endlegend\b|caption\b|newpage\b|autonumber\b|activate\b|deactivate\b|destroy\b|create\b|return\b|ref\b|end ref\b|delay\b|\.\.\.|\|\|\||==|mainframe\b|allowmixing\b|set\b|together\b|sprite\b)/;

function readBody(text: string, notes: Notes): Body {
  const source = text.replace(/\/'[\s\S]*?'\//g, (match) => match.replace(/[^\n]/g, " "));
  const all = source.split(/\r?\n/).map((raw, index) => ({ text: raw.trim(), number: index + 1 }));
  const startIndex = all.findIndex((line) => /^@start\w+/.test(line.text));
  const tag = startIndex >= 0 ? /^@start(\w+)/.exec(all[startIndex]!.text)![1]!.toLowerCase() : "uml";
  const endIndex = all.findIndex((line, index) => index > startIndex && /^@end\w+/.test(line.text));
  const inside = all.slice(startIndex + 1, endIndex < 0 ? all.length : endIndex);
  if (startIndex >= 0 && all.slice(endIndex + 1).some((line) => /^@start/.test(line.text))) notes.add(undefined, "only the first diagram in the file is imported");
  let title: string | undefined;
  let direction: "right" | undefined;
  const lines: Line[] = [];
  let skipDepth = 0;
  let inNote = false;
  for (const line of inside) {
    const text = line.text;
    if (text === "" || text.startsWith("'")) continue;
    if (skipDepth > 0) {
      if (text.endsWith("{")) skipDepth++;
      if (text === "}" || text.startsWith("}")) skipDepth--;
      continue;
    }
    if (/^skinparam\b.*\{$/.test(text) || /^(legend|header|footer)\b/.test(text) && text.endsWith("{")) {
      notes.add(line.number, "styling is not imported", text);
      skipDepth = 1;
      continue;
    }
    if (/^legend\b/.test(text) && !/endlegend/.test(text)) {
      notes.add(line.number, "legends are not imported");
      inNote = true;
      continue;
    }
    if (inNote) {
      if (/^end\s?legend$/.test(text)) inNote = false;
      continue;
    }
    const titled = /^title\s+(.+)$/.exec(text);
    if (titled) {
      title = unquote(titled[1]!);
      continue;
    }
    if (/^left to right direction$/i.test(text)) {
      direction = "right";
      continue;
    }
    if (/^top to bottom direction$/i.test(text)) continue;
    lines.push(line);
  }
  return { tag, lines, title, direction };
}

type PumlKind = "sequence" | "activity" | "class" | "state" | "component" | "mindmap";

function detect(body: Body): PumlKind {
  if (body.tag === "mindmap" || body.tag === "wbs") return "mindmap";
  if (body.tag !== "uml") throw new ImportError(`@start${body.tag} diagrams are not supported; supported: sequence, activity, class, state, component, use case, deployment, mind map and WBS`);
  const texts = body.lines.map((line) => line.text);
  const has = (pattern: RegExp): boolean => texts.some((text) => pattern.test(text));
  if (has(/^:.*[;|<>\]}/]$/) || has(/^(start|stop)$/) || has(/^if\s*\(.*\)\s*then/) || has(/^\|[^|]+\|/)) return "activity";
  if (has(/^(abstract\s+class|abstract|class|interface|enum|annotation)\s+/) || has(/<\|--|--\|>|<\|\.\.|\.\.\|>/)) return "class";
  if (has(/\[\*\]/) || has(/^state\s/)) return "state";
  if (has(/^\[[^\]]+\]/) || has(/^(component|node|cloud|package|rectangle|usecase|frame|folder|artifact|storage)\s/) || has(/^\(.+\)\s*-/)) return "component";
  if (has(/^(participant|boundary|control|entity|collections)\s/) || has(/^(alt|loop|opt|par|group|critical|break)\b/) || has(/^note\s+over\b/i)) return "sequence";
  if (has(/^\S+\s*-+>+\s*\S+\s*:/)) return "sequence";
  return "component";
}

function nameAndLabel(raw: string): { name: string; label: string | undefined } {
  const text = raw.replace(/<<[^>]*>>/g, "").replace(/\s#[\w#]+.*$/, "").replace(/\s+order\s+-?\d+\s*$/, "").trim();
  const aliasFirst = /^("[^"]+"|\[[^\]]+\]|\S+)\s+as\s+("[^"]+"|\S+)$/.exec(text);
  if (aliasFirst) {
    const left = stripBrackets(aliasFirst[1]!);
    const right = unquote(aliasFirst[2]!);
    const leftQuoted = /^["[]/.test(aliasFirst[1]!);
    return leftQuoted || /\s/.test(left) ? { name: right, label: left } : { name: left, label: right };
  }
  const plain = stripBrackets(text);
  return { name: plain, label: /\s|[^\w.]/.test(plain) ? plain : undefined };
}

function stripBrackets(text: string): string {
  const trimmed = text.trim();
  if (/^\[.*\]$/.test(trimmed) || /^\(.*\)$/.test(trimmed)) return trimmed.slice(1, -1).trim();
  if (/^:.*:$/.test(trimmed) && trimmed.length > 2) return trimmed.slice(1, -1).trim();
  return unquote(trimmed);
}

const SEQUENCE_TYPES: Record<string, string> = {
  participant: "service",
  actor: "person",
  boundary: "service",
  control: "service",
  entity: "store",
  database: "store",
  collections: "store",
  queue: "queue",
};

const SEQUENCE_ARROW = /\s*([ox]?<{1,2}-{1,2}|-{1,2}(?:\[[^\]]*\])?-*(?:>>|>|\\\\|\\|\/\/|\/|x)[ox]?)\s*/;

function sequence(body: Body, notes: Notes): string[] {
  const out: string[] = [];
  const ids = new Map<string, string>();
  const idFor = (raw: string): string => {
    const name = raw.trim().replace(/[+-]{2}$/, "").replace(/\*\*$/, "").replace(/!!$/, "").trim();
    const key = unquote(name);
    const known = ids.get(key);
    if (known) return known;
    const id = safeId(key);
    ids.set(key, id);
    if (id !== key) out.push(`service ${id} ${quote(key)}`);
    return id;
  };
  const blocks: string[] = [];
  const pad = (): string => "  ".repeat(blocks.length);
  let note: { over: string[]; text: string[] } | undefined;
  for (const line of body.lines) {
    const text = line.text;
    if (note) {
      if (/^end\s?note$/i.test(text)) {
        out.push(`${pad()}note over ${note.over.join(", ")}: ${note.text.join(" ")}`);
        note = undefined;
      } else note.text.push(text);
      continue;
    }
    const declaration = /^(participant|actor|boundary|control|entity|database|collections|queue)\s+(.+)$/.exec(text);
    if (declaration) {
      const { name, label } = nameAndLabel(declaration[2]!);
      const id = safeId(name);
      ids.set(name, id);
      if (label !== undefined) ids.set(label, id);
      out.push(`${SEQUENCE_TYPES[declaration[1]!]} ${id}${label !== undefined || id !== name ? ` ${quote(label ?? name)}` : ""}`);
      continue;
    }
    const noted = /^[hr]?note\s+(over|left of|right of)\s+([^:]+?)\s*(?::\s*(.*))?$/i.exec(text);
    if (noted) {
      const over = noted[2]!.split(",").map((part) => idFor(part));
      if (noted[3] === undefined) note = { over, text: [] };
      else out.push(`${pad()}note over ${over.join(", ")}: ${noted[3]}`);
      continue;
    }
    if (/^[hr]?note\b/i.test(text)) {
      notes.add(line.number, "notes attached to a message are not imported", text);
      if (!text.includes(":")) note = { over: [], text: [] };
      continue;
    }
    const block = /^(alt|opt|loop|par|group|critical|break)\b\s*(.*)$/.exec(text);
    if (block) {
      const type = block[1] === "alt" || block[1] === "opt" || block[1] === "loop" || block[1] === "par" ? block[1] : "opt";
      if (type !== block[1]) notes.add(line.number, `${block[1]} is imported as opt`);
      out.push(`${pad()}${type}${block[2] ? ` ${block[2]}` : ""}`);
      blocks.push(type);
      continue;
    }
    const branch = /^else\b\s*(.*)$/.exec(text);
    if (branch && blocks.length > 0) {
      out.push(`${"  ".repeat(blocks.length - 1)}${blocks.at(-1) === "par" ? "and" : "else"}${branch[1] ? ` ${branch[1]}` : ""}`);
      continue;
    }
    if (text === "end" && blocks.length > 0) {
      blocks.pop();
      out.push(`${pad()}end`);
      continue;
    }
    if (IGNORED.test(text) || /^==.*==$/.test(text)) {
      notes.add(line.number, "not imported", text);
      continue;
    }
    const arrow = SEQUENCE_ARROW.exec(text);
    if (arrow && arrow.index > 0) {
      const left = text.slice(0, arrow.index);
      const rest = text.slice(arrow.index + arrow[0].length);
      const colon = rest.indexOf(":");
      const right = colon < 0 ? rest : rest.slice(0, colon);
      const label = colon < 0 ? "" : rest.slice(colon + 1).trim();
      if (/^[[\]]$/.test(left.trim()) || /^[[\]]$/.test(right.trim())) {
        notes.add(line.number, "messages from or to outside the diagram are not imported", text);
        continue;
      }
      const symbol = arrow[1]!;
      const reversed = symbol.includes("<");
      const from = idFor(reversed ? right : left);
      const to = idFor(reversed ? left : right);
      const dg = /x$|^x/.test(symbol) ? "-x" : /--/.test(symbol) ? "-->" : />>|\\|\//.test(symbol) || /<</.test(symbol) ? "->>" : "->";
      out.push(`${pad()}${from} ${dg} ${to}${label ? `: ${label}` : ""}`);
      continue;
    }
    notes.add(line.number, "could not read this line", text);
  }
  while (blocks.pop()) out.push(`${pad()}end`);
  return out;
}

type Tail = { node: string; label?: string | undefined };

type Frame =
  | { type: "if"; decision: string; ends: Tail[]; hadElse: boolean; elseLabel: string | undefined }
  | { type: "while"; decision: string }
  | { type: "repeat"; head: string | undefined; entry: Tail[] }
  | { type: "fork"; origin: Tail[]; ends: Tail[] };

function activity(body: Body, notes: Notes): { kind: string; lines: string[] } {
  const graph = new GraphBuilder();
  const counts = new Map<string, number>();
  const nextId = (prefix: string): string => {
    const count = (counts.get(prefix) ?? 0) + 1;
    counts.set(prefix, count);
    return `${prefix}${count}`;
  };
  let lane: string | undefined;
  const lanes = new Map<string, string>();
  let tails: Tail[] = [];
  let pendingLabel: string | undefined;
  const frames: Frame[] = [];
  const connect = (target: string): void => {
    for (const tail of tails) graph.edge(tail.node, target, "->", tail.label ?? pendingLabel);
    pendingLabel = undefined;
  };
  const add = (type: string, label: string | undefined, prefix: string): string => {
    const id = nextId(prefix);
    graph.node(id, type, label, lane);
    const repeat = frames.at(-1);
    if (repeat?.type === "repeat" && repeat.head === undefined) repeat.head = id;
    return id;
  };
  let pending: { text: string[]; line: number } | undefined;
  const closesStep = (text: string): boolean => /[;|<>\]}/]$/.test(text);
  for (const line of body.lines) {
    let text = line.text;
    if (pending) {
      pending.text.push(text);
      if (!closesStep(text)) continue;
      text = pending.text.join(" ");
      pending = undefined;
    } else if (text.startsWith(":") && !closesStep(text)) {
      pending = { text: [text], line: line.number };
      continue;
    }
    const laneMatch = /^\|(?:#?[\w#]+\|)?([^|]+)\|$/.exec(text);
    if (laneMatch) {
      const name = laneMatch[1]!.trim();
      let id = lanes.get(name);
      if (!id) {
        id = safeId(name);
        lanes.set(name, id);
        graph.node(id, "lane", name);
      }
      lane = id;
      continue;
    }
    if (text === "start") {
      const id = add("start", "Start", "start");
      connect(id);
      tails = [{ node: id }];
      continue;
    }
    if (text === "stop" || text === "end") {
      const id = add("end", "End", "end");
      connect(id);
      tails = [];
      continue;
    }
    if (text === "kill" || text === "detach") {
      tails = [];
      continue;
    }
    const step = /^:([\s\S]*)[;|<>\]}/]$/.exec(text);
    if (step) {
      const id = add("step", step[1]!.replace(/\\n/g, " ").replace(/\s+/g, " ").trim(), "step");
      connect(id);
      tails = [{ node: id }];
      continue;
    }
    const label = /^->\s*(.*?);?$/.exec(text);
    if (label) {
      pendingLabel = label[1]!.trim() || undefined;
      continue;
    }
    const opening = /^if\s*\((.*?)\)\s*(?:then\s*(?:\((.*?)\))?|is\s*\((.*?)\)\s*then)?\s*$/.exec(text);
    if (opening) {
      const id = add("decision", opening[1]!.trim(), "decision");
      connect(id);
      frames.push({ type: "if", decision: id, ends: [], hadElse: false, elseLabel: undefined });
      tails = [{ node: id, label: opening[2] ?? opening[3] }];
      continue;
    }
    const elseIf = /^else\s*if\s*\((.*?)\)\s*then\s*(?:\((.*?)\))?$|^elseif\s*\((.*?)\)\s*then\s*(?:\((.*?)\))?$/.exec(text);
    const frame = frames.at(-1);
    if (elseIf && frame?.type === "if") {
      frame.ends.push(...tails);
      const id = add("decision", (elseIf[1] ?? elseIf[3] ?? "").trim(), "decision");
      graph.edge(frame.decision, id, "->", "no");
      frame.decision = id;
      tails = [{ node: id, label: elseIf[2] ?? elseIf[4] }];
      continue;
    }
    const otherwise = /^else\s*(?:\((.*)\))?$/.exec(text);
    if (otherwise && frame?.type === "if") {
      frame.ends.push(...tails);
      frame.hadElse = true;
      tails = [{ node: frame.decision, label: otherwise[1] ?? "no" }];
      continue;
    }
    if (/^end\s?if$/.test(text) && frame?.type === "if") {
      frames.pop();
      frame.ends.push(...tails);
      if (!frame.hadElse) frame.ends.push({ node: frame.decision, label: "no" });
      tails = frame.ends;
      continue;
    }
    const loop = /^while\s*\((.*?)\)\s*(?:is\s*\((.*?)\))?\s*$/.exec(text);
    if (loop) {
      const id = add("decision", loop[1]!.trim(), "decision");
      connect(id);
      frames.push({ type: "while", decision: id });
      tails = [{ node: id, label: loop[2] ?? "yes" }];
      continue;
    }
    const loopEnd = /^end\s?while\s*(?:\((.*)\))?$/.exec(text);
    if (loopEnd && frame?.type === "while") {
      frames.pop();
      connect(frame.decision);
      tails = [{ node: frame.decision, label: loopEnd[1] ?? "no" }];
      continue;
    }
    if (text === "repeat") {
      frames.push({ type: "repeat", head: undefined, entry: tails });
      continue;
    }
    const repeatEnd = /^repeat\s*while\s*\((.*?)\)\s*(?:is\s*\((.*?)\))?\s*(?:not\s*\((.*?)\))?$/.exec(text);
    if (repeatEnd && frame?.type === "repeat") {
      frames.pop();
      const id = add("decision", repeatEnd[1]!.trim(), "decision");
      connect(id);
      if (frame.head) graph.edge(id, frame.head, "->", repeatEnd[2] ?? "yes");
      tails = [{ node: id, label: repeatEnd[3] ?? "no" }];
      continue;
    }
    if (text === "fork" || text === "split") {
      notes.add(line.number, "parallel branches are imported as plain branches");
      frames.push({ type: "fork", origin: tails, ends: [] });
      continue;
    }
    if ((text === "fork again" || text === "split again") && frame?.type === "fork") {
      frame.ends.push(...tails);
      tails = frame.origin;
      continue;
    }
    if (/^end\s?(fork|split|merge)/.test(text) && frame?.type === "fork") {
      frames.pop();
      frame.ends.push(...tails);
      tails = frame.ends;
      continue;
    }
    if (/^(floating\s+)?note\b/.test(text)) {
      notes.add(line.number, "notes are not imported", text);
      continue;
    }
    if (IGNORED.test(text) || /^(partition|group|package|rectangle|card)\b/.test(text) || text === "}" || text === "end group") {
      notes.add(line.number, "not imported", text);
      continue;
    }
    notes.add(line.number, "could not read this line", text);
  }
  if (body.direction) graph.direction = body.direction;
  return { kind: lanes.size > 0 ? "swimlane" : "flow", lines: graph.lines() };
}

const CLASS_RELATION = /^("[^"]+"|[\w.$]+)\s*(?:"([^"]*)"\s*)?(<\||[<*o#x}+^]?)([-.]{1,}(?:\[[^\]]*\])?(?:left|right|up|down|l|r|u|d)?[-.]*)(\|>|[>*o#x{+^]?)\s*(?:"([^"]*)"\s*)?("[^"]+"|[\w.$]+)\s*(?::\s*(.*))?$/;

const CLASS_TYPES: Record<string, string> = { class: "class", "abstract class": "abstract", abstract: "abstract", interface: "interface", enum: "enum", annotation: "interface", entity: "class" };

function classDiagram(body: Body, notes: Notes): string[] {
  type Record = { id: string; type: string; label: string | undefined; members: string[] };
  const records = new Map<string, Record>();
  const order: Record[] = [];
  const relations: string[] = [];
  const record = (raw: string, type = "class"): Record => {
    const name = unquote(raw);
    const id = safeId(name);
    let entry = records.get(id);
    if (!entry) {
      entry = { id, type, label: id !== name ? name : undefined, members: [] };
      records.set(id, entry);
      order.push(entry);
    } else if (type !== "class") entry.type = type;
    return entry;
  };
  let open: Record | undefined;
  for (const line of body.lines) {
    const text = line.text;
    if (open) {
      if (text === "}") {
        open = undefined;
        continue;
      }
      if (/^([-.=_]{2,})(.*?)\1?$/.test(text)) continue;
      open.members.push(text.replace(/\{(static|abstract|classifier)\}\s*/g, ""));
      continue;
    }
    const declared = /^(abstract\s+class|abstract|class|interface|enum|annotation|entity)\s+("[^"]+"|[\w.$]+)(?:\s+as\s+([\w.$]+))?\s*(?:<[^>]*>)?\s*(?:<<[^>]*>>)?\s*(?:#[\w#]+)?\s*(\{)?\s*(\})?$/.exec(text);
    if (declared) {
      const type = CLASS_TYPES[declared[1]!.replace(/\s+/g, " ")] ?? "class";
      if (declared[1] === "annotation") notes.add(line.number, "annotations are imported as interfaces");
      const entry = record(declared[3] ?? declared[2]!, type);
      if (declared[3]) entry.label = unquote(declared[2]!);
      if (declared[4] && !declared[5]) open = entry;
      continue;
    }
    const member = /^("[^"]+"|[\w.$]+)\s*:\s*(.+)$/.exec(text);
    if (member && !CLASS_RELATION.test(text)) {
      record(member[1]!).members.push(member[2]!.trim());
      continue;
    }
    const relation = CLASS_RELATION.exec(text);
    if (relation) {
      const [, left, leftMultiplicity, leftEnd = "", line_ = "", rightEnd = "", rightMultiplicity, right, label] = relation;
      if (leftMultiplicity !== undefined || rightMultiplicity !== undefined) notes.add(line.number, "multiplicities are not imported", text);
      const allowedLeft = ["<|", "<", "*", "o", ""].includes(leftEnd) ? leftEnd : "";
      const allowedRight = ["|>", ">", "*", "o", ""].includes(rightEnd) ? rightEnd : "";
      if (allowedLeft !== leftEnd || allowedRight !== rightEnd) notes.add(line.number, "this arrow end has no dg equivalent and is drawn plain", text);
      const from = record(left!).id;
      const to = record(right!).id;
      const dash = line_.includes(".") ? ".." : "--";
      relations.push(`${from} ${allowedLeft}${dash}${allowedRight} ${to}${label ? ` ${quote(label.trim())}` : ""}`);
      continue;
    }
    if (/^(package|namespace)\b/.test(text) || text === "}") {
      if (text !== "}") notes.add(line.number, "packages are flattened", text);
      continue;
    }
    if (/^note\b/.test(text)) {
      notes.add(line.number, "notes are not imported", text);
      continue;
    }
    if (IGNORED.test(text)) {
      notes.add(line.number, "not imported", text);
      continue;
    }
    notes.add(line.number, "could not read this line", text);
  }
  const out: string[] = [];
  for (const entry of order) {
    const head = `${entry.type} ${entry.id}${entry.label !== undefined ? ` ${quote(entry.label)}` : ""}`;
    if (entry.members.length === 0) {
      out.push(head);
      continue;
    }
    out.push(`${head} {`, ...entry.members.map((member) => `  ${member}`), "}");
  }
  return [...out, ...relations];
}

const STATE_ARROW = /^(\[\*\]|"[^"]+"|[\w.]+)\s*-+(?:\[[^\]]*\])?(?:up|down|left|right|u|d|l|r)?-*>\s*(\[\*\]|"[^"]+"|[\w.]+)\s*(?::\s*(.*))?$/;

function stateDiagram(body: Body, notes: Notes): string[] {
  const out: string[] = [];
  const declared = new Set<string>();
  const ids = new Map<string, string>();
  let depth = 0;
  let inNote = false;
  const endpoint = (raw: string): string => {
    if (raw === "[*]") return raw;
    const name = unquote(raw);
    return ids.get(name) ?? safeId(name);
  };
  for (const line of body.lines) {
    const text = line.text;
    if (inNote) {
      if (/^end\s?note$/.test(text)) inNote = false;
      continue;
    }
    const pad = "  ".repeat(depth);
    if (text === "}") {
      if (depth > 0) {
        depth--;
        out.push(`${"  ".repeat(depth)}}`);
      }
      continue;
    }
    const declaration = /^state\s+(?:"([^"]+)"\s+as\s+([\w.]+)|([\w.]+)\s+as\s+"([^"]+)"|([\w.]+))\s*(<<\w+>>)?\s*(?:#[\w#;.]+)?\s*(\{)?\s*(?::\s*(.*))?$/.exec(text);
    if (declaration) {
      const name = declaration[2] ?? declaration[3] ?? declaration[5]!;
      const label = declaration[1] ?? declaration[4];
      const id = safeId(name);
      ids.set(name, id);
      if (label !== undefined) ids.set(label, id);
      const stereotype = declaration[6];
      if (declaration[8]) notes.add(line.number, "state descriptions are not imported", text);
      if (stereotype !== undefined && stereotype !== "<<choice>>") notes.add(line.number, `${stereotype} is imported as a choice`);
      const type = stereotype !== undefined ? "choice" : "state";
      const opens = declaration[7] !== undefined;
      if (declared.has(id) && !opens) continue;
      declared.add(id);
      out.push(`${pad}${type} ${id}${label !== undefined ? ` ${quote(label)}` : ""}${opens ? " {" : ""}`);
      if (opens) depth++;
      continue;
    }
    const transition = STATE_ARROW.exec(text);
    if (transition) {
      out.push(`${pad}${endpoint(transition[1]!)} -> ${endpoint(transition[2]!)}${transition[3] ? `: ${transition[3].trim()}` : ""}`);
      continue;
    }
    const described = /^([\w.]+)\s*:\s*(.+)$/.exec(text);
    if (described) {
      notes.add(line.number, "state descriptions are not imported", text);
      continue;
    }
    if (/^note\b/.test(text)) {
      notes.add(line.number, "notes are not imported", text);
      if (!text.includes(":")) inNote = true;
      continue;
    }
    if (text === "--" || text === "||") {
      notes.add(line.number, "concurrent regions are drawn as one");
      continue;
    }
    if (IGNORED.test(text)) {
      notes.add(line.number, "not imported", text);
      continue;
    }
    notes.add(line.number, "could not read this line", text);
  }
  while (depth > 0) {
    depth--;
    out.push(`${"  ".repeat(depth)}}`);
  }
  return out;
}

const COMPONENT_TYPES: Record<string, string> = {
  component: "service",
  node: "service",
  rectangle: "service",
  agent: "service",
  artifact: "service",
  file: "service",
  card: "service",
  hexagon: "service",
  process: "service",
  system: "service",
  usecase: "service",
  interface: "service",
  boundary: "service",
  control: "service",
  entity: "service",
  label: "service",
  database: "store",
  storage: "store",
  collections: "store",
  stack: "store",
  queue: "queue",
  actor: "person",
  person: "person",
  cloud: "external",
  package: "group",
  frame: "group",
  folder: "group",
};

const ELEMENT = '(\\[[^\\]]+\\]|\\([^)]+\\)|:[^:]+:|"[^"]+"|[\\w.]+)';
const COMPONENT_LINK = new RegExp(`^${ELEMENT}\\s*(<?[-.]+(?:\\[[^\\]]*\\])?(?:up|down|left|right|u|d|l|r)?[-.]*>?)\\s*${ELEMENT}\\s*(?::\\s*(.*))?$`);

function component(body: Body, notes: Notes): string[] {
  const graph = new GraphBuilder();
  const ids = new Map<string, string>();
  const stack: string[] = [];
  const element = (raw: string): string => {
    const name = stripBrackets(raw);
    const known = ids.get(name);
    if (known) return known;
    const id = safeId(name);
    ids.set(name, id);
    const type = raw.startsWith(":") ? "person" : "service";
    graph.node(id, type, name, stack.at(-1));
    return id;
  };
  for (const line of body.lines) {
    const text = line.text;
    if (text === "}") {
      stack.pop();
      continue;
    }
    const declared = new RegExp(`^(${Object.keys(COMPONENT_TYPES).join("|")})\\s+(.+?)\\s*(\\{)?$`).exec(text);
    if (declared) {
      const keyword = declared[1]!;
      const opens = declared[3] !== undefined;
      const { name, label } = nameAndLabel(declared[2]!);
      const id = safeId(name);
      ids.set(name, id);
      if (label !== undefined) ids.set(label, id);
      const type = opens ? "group" : COMPONENT_TYPES[keyword] === "group" ? "service" : COMPONENT_TYPES[keyword]!;
      graph.node(id, type, label ?? name, stack.at(-1));
      if (opens) stack.push(id);
      continue;
    }
    const shorthand = /^(\[[^\]]+\]|\([^)]+\)|:[^:]+:)(?:\s+as\s+([\w.]+))?\s*$/.exec(text);
    if (shorthand) {
      const name = stripBrackets(shorthand[1]!);
      const id = safeId(shorthand[2] ?? name);
      ids.set(name, id);
      if (shorthand[2]) ids.set(shorthand[2], id);
      graph.node(id, shorthand[1]!.startsWith(":") ? "person" : "service", name, stack.at(-1));
      continue;
    }
    const link = COMPONENT_LINK.exec(text);
    if (link) {
      const symbol = link[2]!;
      const reversed = symbol.startsWith("<") && !symbol.endsWith(">");
      const from = element(reversed ? link[3]! : link[1]!);
      const to = element(reversed ? link[1]! : link[3]!);
      graph.edge(from, to, symbol.includes(".") ? "-->" : "->", link[4]);
      continue;
    }
    if (/^note\b/.test(text)) {
      notes.add(line.number, "notes are not imported", text);
      continue;
    }
    if (IGNORED.test(text) || /^(port|portin|portout)\b/.test(text)) {
      notes.add(line.number, "not imported", text);
      continue;
    }
    notes.add(line.number, "could not read this line", text);
  }
  if (body.direction) graph.direction = body.direction;
  return graph.lines();
}

function mindmap(body: Body, notes: Notes): string[] {
  const out: string[] = [];
  let pending: { depth: number; text: string[] } | undefined;
  const flush = (): void => {
    if (!pending) return;
    out.push(`${"  ".repeat(Math.max(0, pending.depth - 1))}${pending.text.join(" ").trim()}`);
    pending = undefined;
  };
  for (const line of body.lines) {
    const text = line.text;
    if (pending && pending.text.length > 0 && pending.text[0] === "\u0000") {
      if (text.endsWith(";")) {
        pending.text = [...pending.text.slice(1), text.slice(0, -1)];
        flush();
      } else pending.text.push(text);
      continue;
    }
    const item = /^([*+-]+|#+)(_)?(?:\[#?\w+\])?\s*(:)?\s*(.*)$/.exec(text);
    if (item) {
      flush();
      const depth = item[1]!.length;
      if (item[3]) {
        const body_ = item[4]!;
        if (body_.endsWith(";")) out.push(`${"  ".repeat(depth - 1)}${body_.slice(0, -1).trim()}`);
        else pending = { depth, text: ["\u0000", body_] };
        continue;
      }
      pending = { depth, text: [item[4]!] };
      continue;
    }
    if (IGNORED.test(text)) {
      notes.add(line.number, "not imported", text);
      continue;
    }
    notes.add(line.number, "could not read this line", text);
  }
  flush();
  return out;
}

export function importPlantUml(text: string): ImportResult {
  const notes = new Notes();
  const body = readBody(text, notes);
  const kind = detect(body);
  if (kind === "activity") {
    const result = activity(body, notes);
    return finish(result.kind, body.title, result.lines, notes);
  }
  if (kind === "sequence") return finish("sequence", body.title, sequence(body, notes), notes);
  if (kind === "class") return finish("class", body.title, classDiagram(body, notes), notes);
  if (kind === "state") return finish("state", body.title, stateDiagram(body, notes), notes);
  if (kind === "mindmap") return finish("mindmap", body.title, mindmap(body, notes), notes);
  return finish("architecture", body.title, component(body, notes), notes);
}
