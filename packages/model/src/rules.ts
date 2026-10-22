import { KINDS } from "./kinds.ts";
import { RECORD_NODE_TYPES, type DiagramKind, type Document, type Edge, type NodeType } from "./schema.ts";

export const NODE_TYPES_BY_KIND = Object.fromEntries(
  Object.values(KINDS).map((spec) => [spec.kind, spec.nodeTypes]),
) as Record<DiagramKind, readonly string[]>;

export const IMPLICIT_NODE_TYPE = Object.fromEntries(
  Object.values(KINDS).map((spec) => [spec.kind, spec.implicitType]),
) as Record<DiagramKind, NodeType>;

export function isRecordType(type: string): boolean {
  return (RECORD_NODE_TYPES as readonly string[]).includes(type);
}

export function nodeTypeAllowed(kind: DiagramKind, type: string): boolean {
  return NODE_TYPES_BY_KIND[kind].includes(type);
}

export function isContainer(kind: DiagramKind, type: string): boolean {
  return (KINDS[kind].containers as readonly string[]).includes(type);
}

export function edgeId(from: string, to: string, occurrence: number): string {
  return `${from}->${to}#${occurrence}`;
}

export function nextEdgeId(edges: readonly Edge[], from: string, to: string): string {
  const occurrence = edges.filter((edge) => edge.from === from && edge.to === to).length + 1;
  return edgeId(from, to, occurrence);
}

export function emptyDocument(kind: DiagramKind): Document {
  return { version: "dg/1", kind, uses: [], nodes: [], edges: [] };
}
