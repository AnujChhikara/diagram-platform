import { exportMermaid, type MermaidExport } from "@dg/mermaid";
import { visibleGraph } from "@dg/layout";
import type { Compiled } from "./workspace.ts";

export function toMermaid(compiled: Compiled): MermaidExport {
  const { doc, used } = compiled;
  if(doc.kind === "deployment")return exportMermaid(doc);
  if (used.nodes.length === 0 && !doc.view?.show && !doc.view?.hide) return exportMermaid(doc);
  const { nodes, edges } = visibleGraph(doc, used);
  return exportMermaid({ ...doc, nodes, edges, uses: [] });
}
