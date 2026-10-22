import { parse, print, quote, type Diagnostic } from "@dg/dsl";

export type ImportResult = { source: string; kind: string; warnings: string[]; diagnostics: Diagnostic[] };

export class ImportError extends Error {}

const ID_SAFE = /[^A-Za-z0-9_]/g;

export function safeId(raw: string): string {
  const cleaned = raw.trim().replace(ID_SAFE, "_").replace(/_+/g, "_").replace(/^_+(?=.)/, "").replace(/(?<=.)_+$/, "");
  if (cleaned === "" || cleaned === "_") return "node";
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `n_${cleaned}`;
}

export function unquote(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1).replace(/\\(["'\\])/g, "$1");
  }
  return trimmed;
}

export class Notes {
  readonly list: string[] = [];

  add(line: number | undefined, reason: string, text?: string): void {
    const where = line === undefined ? "" : `line ${line}: `;
    const what = text === undefined || text.trim() === "" ? "" : `: ${text.trim()}`;
    this.list.push(`${where}${reason}${what}`);
  }
}

export type GraphNode = { id: string; type: string; label?: string | undefined; parent?: string | undefined; attrs?: Record<string, string> };

export type GraphEdge = { from: string; to: string; arrow: string; label?: string | undefined };

const BARE_VALUE = /^[A-Za-z0-9_./:@+-]+$/;

export class GraphBuilder {
  readonly nodes = new Map<string, GraphNode>();
  readonly edges: GraphEdge[] = [];
  readonly pins = new Map<string, { x: number; y: number }>();
  direction: "right" | "down" | undefined;

  node(id: string, type: string, label?: string, parent?: string): GraphNode {
    const existing = this.nodes.get(id);
    if (existing) {
      if (label !== undefined && label !== "" && label !== id) existing.label = label;
      if (parent !== undefined) existing.parent = parent;
      return existing;
    }
    const node: GraphNode = { id, type };
    if (label !== undefined && label !== "" && label !== id) node.label = label;
    if (parent !== undefined) node.parent = parent;
    this.nodes.set(id, node);
    return node;
  }

  edge(from: string, to: string, arrow = "->", label?: string): void {
    const trimmed = label?.trim();
    this.edges.push(trimmed ? { from, to, arrow, label: trimmed } : { from, to, arrow });
  }

  lines(): string[] {
    const out: string[] = [];
    if (this.direction) out.push(`direction ${this.direction}`);
    const children = new Map<string | undefined, GraphNode[]>();
    for (const node of this.nodes.values()) {
      const parent = node.parent !== undefined && this.nodes.has(node.parent) ? node.parent : undefined;
      children.set(parent, [...(children.get(parent) ?? []), node]);
    }
    const visit = (node: GraphNode, depth: number): void => {
      const pad = "  ".repeat(depth);
      const label = node.label !== undefined && node.label !== node.id ? ` ${quote(node.label)}` : "";
      const attrs = Object.entries(node.attrs ?? {})
        .map(([key, value]) => ` ${key}=${BARE_VALUE.test(value) ? value : quote(value)}`)
        .join("");
      const inner = children.get(node.id) ?? [];
      if (inner.length === 0) {
        out.push(`${pad}${node.type} ${node.id}${label}${attrs}`);
        return;
      }
      out.push(`${pad}${node.type} ${node.id}${label}${attrs} {`);
      for (const child of inner) visit(child, depth + 1);
      out.push(`${pad}}`);
    };
    for (const node of children.get(undefined) ?? []) visit(node, 0);
    for (const edge of this.edges) out.push(`${edge.from} ${edge.arrow} ${edge.to}${edge.label ? ` ${quote(edge.label)}` : ""}`);
    if (this.pins.size > 0) {
      out.push("@layout");
      for (const [id, pin] of this.pins) out.push(`pin ${id} ${Math.round(pin.x)} ${Math.round(pin.y)}`);
    }
    return out;
  }
}

export function finish(kind: string, title: string | undefined, lines: readonly string[], notes: Notes): ImportResult {
  const draft = [`${kind}${title ? ` ${quote(title)}` : ""}`, ...lines].join("\n") + "\n";
  const parsed = parse(draft);
  const errors = parsed.diagnostics.filter((item) => item.severity === "error");
  return { source: errors.length === 0 ? print(parsed.doc) : draft, kind, warnings: notes.list, diagnostics: parsed.diagnostics };
}

export type Line = { text: string; number: number };

export function numberedLines(text: string, comment: RegExp): Line[] {
  return text
    .split(/\r?\n/)
    .map((raw, index) => ({ text: raw.replace(comment, "").trim(), number: index + 1 }))
    .filter((line) => line.text !== "");
}
