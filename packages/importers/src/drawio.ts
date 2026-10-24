import { inflateRawSync } from "node:zlib";
import { GraphBuilder, ImportError, Notes, finish, safeId, type ImportResult } from "./common.ts";

type Cell = {
  id: string;
  value: string;
  style: Map<string, string>;
  shape: string;
  vertex: boolean;
  edge: boolean;
  parent: string | undefined;
  source: string | undefined;
  target: string | undefined;
  x: number;
  y: number;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const DRAWIO_MAX_BYTES = 2 * 1024 * 1024;
const DRAWIO_TOO_LARGE = "the draw.io diagram is larger than 2 MiB; split it into smaller pages";

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, code: string) => {
    if (code.startsWith("#x") || code.startsWith("#X")) {
      const value = Number.parseInt(code.slice(2), 16);
      return value <= 0x10ffff ? String.fromCodePoint(value) : match;
    }
    if (code.startsWith("#")) {
      const value = Number(code.slice(1));
      return value <= 0x10ffff ? String.fromCodePoint(value) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

function attributes(tag: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) result.set(match[1]!, decodeEntities(match[2]!));
  return result;
}

export function plainLabel(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/(div|p|li)>/gi, " ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function parseStyle(style: string): { map: Map<string, string>; shape: string } {
  const map = new Map<string, string>();
  let shape = "";
  for (const part of style.split(";")) {
    if (part === "") continue;
    const equals = part.indexOf("=");
    if (equals < 0) {
      if (shape === "") shape = part;
      map.set(part, "1");
    } else map.set(part.slice(0, equals), part.slice(equals + 1));
  }
  return { map, shape: map.get("shape") ?? shape };
}

function isInflateLimit(error: unknown): boolean {
  if ((error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") return true;
  // workerd reports the maxOutputLength cap as a RangeError with no code
  return error instanceof RangeError && (error as { code?: string }).code === undefined && error.message === "Memory limit exceeded";
}

function decompress(text: string): string {
  const bytes = Buffer.from(text.trim(), "base64");
  let encoded: string;
  try {
    // draw.io percent-encodes the XML, which can take three bytes per decoded byte
    encoded = inflateRawSync(bytes, { maxOutputLength: DRAWIO_MAX_BYTES * 3 }).toString("latin1");
  } catch (error) {
    if (isInflateLimit(error)) throw new ImportError(DRAWIO_TOO_LARGE);
    throw new ImportError("could not decompress this draw.io diagram");
  }
  try {
    return decodeURIComponent(encoded);
  } catch {
    throw new ImportError("could not decompress this draw.io diagram");
  }
}

function graphModel(xml: string, notes: Notes): string {
  if (/<mxGraphModel[\s>]/.test(xml) && !/<diagram[\s>]/.test(xml)) return xml;
  const diagrams = [...xml.matchAll(/<diagram\b([^>]*)>([\s\S]*?)<\/diagram>/g)];
  if (diagrams.length === 0) {
    if (/<mxGraphModel[\s>]/.test(xml)) return xml;
    throw new ImportError("no draw.io diagram found; expected <mxfile> or <mxGraphModel>");
  }
  if (diagrams.length > 1) notes.add(undefined, `only the first of ${diagrams.length} pages is imported`);
  const content = diagrams[0]![2]!.trim();
  return content.startsWith("<") ? content : decompress(content);
}

function cells(model: string): Cell[] {
  const result: Cell[] = [];
  const pattern = /<(UserObject|object)\b([^>]*)>\s*(<mxCell\b[^>]*?(?:\/>|>[\s\S]*?<\/mxCell>))\s*<\/\1>|<mxCell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mxCell>)/g;
  for (const match of model.matchAll(pattern)) {
    let attrs: Map<string, string>;
    let inner: string;
    if (match[1]) {
      const wrapper = attributes(match[2]!);
      const cellTag = /<mxCell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mxCell>)/.exec(match[3]!)!;
      attrs = attributes(cellTag[1]!);
      inner = cellTag[2] ?? "";
      attrs.set("id", wrapper.get("id") ?? attrs.get("id") ?? "");
      attrs.set("value", wrapper.get("label") ?? attrs.get("value") ?? "");
    } else {
      attrs = attributes(match[4]!);
      inner = match[5] ?? "";
    }
    const geometry = attributes(/<mxGeometry\b([^>]*)/.exec(inner)?.[1] ?? "");
    const { map, shape } = parseStyle(attrs.get("style") ?? "");
    result.push({
      id: attrs.get("id") ?? "",
      value: plainLabel(attrs.get("value") ?? ""),
      style: map,
      shape,
      vertex: attrs.get("vertex") === "1",
      edge: attrs.get("edge") === "1",
      parent: attrs.get("parent"),
      source: attrs.get("source"),
      target: attrs.get("target"),
      x: Number(geometry.get("x") ?? 0),
      y: Number(geometry.get("y") ?? 0),
    });
  }
  return result;
}

const AWS_ICONS: Record<string, string> = {
  lambda: "aws-lambda",
  lambda_function: "aws-lambda",
  simple_storage_service: "aws-s3",
  s3: "aws-s3",
  rds: "aws-rds",
  aurora: "aws-aurora",
  dynamodb: "aws-dynamodb",
  sqs: "aws-sqs",
  simple_queue_service: "aws-sqs",
  sns: "aws-sns",
  simple_notification_service: "aws-sns",
  api_gateway: "aws-api-gateway",
  cloudfront: "aws-cloudfront",
  ec2: "aws-ec2",
  eks: "aws-eks",
  elastic_kubernetes_service: "aws-eks",
  ecs: "aws-ecs",
  elastic_container_service: "aws-ecs",
  fargate: "aws-fargate",
  elasticache: "aws-elasticache",
  kinesis: "aws-kinesis",
  eventbridge: "aws-eventbridge",
  cognito: "aws-cognito",
  route_53: "aws-route53",
  cloudwatch: "aws-cloudwatch",
  application_load_balancer: "aws-alb",
  elastic_load_balancing: "aws-alb",
  step_functions: "aws-step-functions",
  redshift: "aws-redshift",
  bedrock: "aws-bedrock",
  sagemaker: "aws-sagemaker",
  secrets_manager: "aws-secrets-manager",
};

function iconOf(cell: Cell): string | undefined {
  const reference = cell.style.get("resIcon") ?? (cell.shape.startsWith("mxgraph.aws") ? cell.shape : undefined);
  if (!reference) return undefined;
  const name = reference.split(".").pop() ?? "";
  return AWS_ICONS[name];
}

function isContainer(cell: Cell, all: readonly Cell[]): boolean {
  if (cell.shape === "swimlane" || cell.style.get("container") === "1" || cell.shape === "group" || cell.style.has("group")) return true;
  if (cell.shape.startsWith("mxgraph.aws4.group") || (cell.style.get("grIcon") ?? "").length > 0) return true;
  return all.some((other) => other.vertex && other.parent === cell.id);
}

function isTerminal(cell: Cell): boolean {
  return cell.shape === "ellipse" || cell.shape === "mxgraph.flowchart.terminator" || cell.shape === "mxgraph.flowchart.start_1" || cell.shape === "mxgraph.flowchart.start_2" || (cell.style.get("rounded") === "1" && Number(cell.style.get("arcSize") ?? 0) >= 40);
}

function isDecision(cell: Cell): boolean {
  return cell.shape === "rhombus" || cell.shape === "mxgraph.flowchart.decision";
}

function architectureType(cell: Cell): string {
  const shape = cell.shape.toLowerCase();
  if (/cylinder|datastore|database|mxgraph\.flowchart\.database/.test(shape)) return "store";
  if (/umlactor|actor|person|user/.test(shape)) return "person";
  if (/queue|sqs/.test(shape) || /queue/.test(cell.style.get("resIcon") ?? "")) return "queue";
  if (/cloud/.test(shape)) return "external";
  if (cell.style.get("dashed") === "1") return "external";
  return "service";
}

export type DrawioOptions = { keepPositions?: boolean };

export function importDrawio(xml: string, options: DrawioOptions = {}): ImportResult {
  const notes = new Notes();
  const model = graphModel(xml, notes);
  if (Buffer.byteLength(model, "utf8") > DRAWIO_MAX_BYTES) throw new ImportError(DRAWIO_TOO_LARGE);
  const all = cells(model);
  const byId = new Map(all.map((cell) => [cell.id, cell]));
  const roots = new Set(all.filter((cell) => !cell.vertex && !cell.edge).map((cell) => cell.id));
  const edgeIds = new Set(all.filter((cell) => cell.edge).map((cell) => cell.id));
  const edgeLabels = new Map<string, string>();
  const vertices: Cell[] = [];
  for (const cell of all) {
    if (!cell.vertex) continue;
    if (cell.parent !== undefined && edgeIds.has(cell.parent)) {
      if (cell.value) edgeLabels.set(cell.parent, [edgeLabels.get(cell.parent), cell.value].filter(Boolean).join(" "));
      continue;
    }
    if ((cell.shape === "text" || cell.style.has("text")) && !all.some((other) => other.edge && (other.source === cell.id || other.target === cell.id))) {
      if (cell.value) notes.add(undefined, "free text is not imported", cell.value);
      continue;
    }
    vertices.push(cell);
  }
  if (vertices.length === 0) throw new ImportError("the draw.io diagram has no shapes");
  const flow = vertices.some((cell) => isDecision(cell) || isTerminal(cell));
  const ids = new Map<string, string>();
  const taken = new Set<string>();
  for (const cell of vertices) {
    let base = safeId(cell.value || cell.id);
    if (base.length > 24) base = safeId(cell.id);
    let id = base;
    for (let suffix = 2; taken.has(id); suffix++) id = `${base}_${suffix}`;
    taken.add(id);
    ids.set(cell.id, id);
  }
  const graph = new GraphBuilder();
  const absolute = (cell: Cell): { x: number; y: number } => {
    const parent = cell.parent !== undefined ? byId.get(cell.parent) : undefined;
    if (!parent || roots.has(parent.id) || !parent.vertex) return { x: cell.x, y: cell.y };
    const offset = absolute(parent);
    return { x: offset.x + cell.x, y: offset.y + cell.y };
  };
  const incoming = new Set(all.filter((cell) => cell.edge && cell.target).map((cell) => cell.target!));
  const outgoing = new Set(all.filter((cell) => cell.edge && cell.source).map((cell) => cell.source!));
  for (const cell of vertices) {
    const id = ids.get(cell.id)!;
    const parent = cell.parent !== undefined && ids.has(cell.parent) ? ids.get(cell.parent) : undefined;
    let type: string;
    if (isContainer(cell, vertices)) type = "group";
    else if (flow) type = isDecision(cell) ? "decision" : isTerminal(cell) ? (!incoming.has(cell.id) ? "start" : !outgoing.has(cell.id) ? "end" : "step") : "step";
    else type = architectureType(cell);
    const node = graph.node(id, type, cell.value || undefined, parent);
    const icon = flow ? undefined : iconOf(cell);
    if (icon && type !== "group") node.attrs = { icon };
    if (type !== "group" && (options.keepPositions ?? true)) graph.pins.set(id, absolute(cell));
  }
  for (const cell of all) {
    if (!cell.edge) continue;
    const from = cell.source !== undefined ? ids.get(cell.source) : undefined;
    const to = cell.target !== undefined ? ids.get(cell.target) : undefined;
    if (!from || !to) {
      notes.add(undefined, "an arrow that is not connected at both ends is not imported", cell.value || cell.id);
      continue;
    }
    const reversed = cell.style.get("startArrow") !== undefined && cell.style.get("startArrow") !== "none" && cell.style.get("endArrow") === "none";
    const dashed = cell.style.get("dashed") === "1";
    const label = [cell.value, edgeLabels.get(cell.id)].filter(Boolean).join(" ") || undefined;
    graph.edge(reversed ? to : from, reversed ? from : to, dashed ? "-->" : "->", label);
  }
  if (all.some((cell) => cell.style.has("fillColor") || cell.style.has("strokeColor"))) notes.add(undefined, "colours and styles are not imported");
  return finish(flow ? "flow" : "architecture", undefined, graph.lines(), notes);
}
