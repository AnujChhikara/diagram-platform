import { hasErrors, parse, type Diagnostic } from "@dg/dsl";
import type { Document, Edge, Node } from "@dg/model";

export type Files = Readonly<Record<string, string>>;

export type Compiled = {
  doc: Document;
  diagnostics: Diagnostic[];
  used: { nodes: Node[]; edges: Edge[] };
  ok: boolean;
  entry: string;
  sources: Record<string, string>;
};

export function normalisePath(path: string, from = ""): string {
  const base = from.includes("/") ? from.slice(0, from.lastIndexOf("/") + 1) : "";
  const parts: string[] = [];
  for (const part of (base + path).split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

export function compile(files: Files, entry: string): Compiled {
  const used = { nodes: [] as Node[], edges: [] as Edge[] };
  const loading = new Set<string>([normalisePath(entry)]);
  const sources: Record<string, string> = {};
  const load = (path: string, from: string): Document | undefined => {
    const name = normalisePath(path, from);
    const source = files[name];
    if (source === undefined || loading.has(name)) return undefined;
    loading.add(name);
    sources[name] = source;
    const firstNode = used.nodes.length;
    const loaded = parse(source, { resolve: (inner) => load(inner, name) }).doc;
    loading.delete(name);
    used.nodes.push(...loaded.nodes);
    used.edges.push(...loaded.edges);
    return { ...loaded, nodes: used.nodes.slice(firstNode) };
  };
  const name = normalisePath(entry);
  const source = files[name] ?? "";
  sources[name] = source;
  const { doc, diagnostics } = parse(source, { resolve: (path) => load(path, entry) });
  return { doc, diagnostics, used, ok: !hasErrors(diagnostics), entry: name, sources };
}
