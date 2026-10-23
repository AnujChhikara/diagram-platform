import { Chart } from "./plot.ts";
import { z } from "zod";

export const MODEL_VERSION = "dg/1";

export const DIAGRAM_KINDS = [
  "model",
  "flow",
  "sequence",
  "architecture",
  "er",
  "class",
  "mindmap",
  "gantt",
  "state",
  "swimlane",
  "timeline",
  "orgchart",
  "c4",
  "quadrant",
  "sankey",
  "venn",
  "usecase", "deployment", "network", "dfd", "tree", "wbs", "git", "chart", "kanban", "journey",
] as const;

export const NODE_TYPES = [
  "person",
  "service",
  "worker",
  "store",
  "queue",
  "external",
  "group",
  "start",
  "end",
  "step",
  "decision",
  "state",
  "table",
  "class",
  "interface",
  "enum",
  "abstract",
  "topic",
  "section",
  "task",
  "milestone",
  "lane",
  "initial",
  "final",
  "choice",
  "event",
  "member",
  "system",
  "container",
  "component",
  "boundary",
  "point",
  "stage",
  "set",
  "overlap",
  "column", "card", "action",
  "branch", "commit",
  "item",
  "usecase", "environment", "host", "instance", "subnet", "device", "port", "process", "trust",
] as const;
export const RECORD_NODE_TYPES = ["table", "class", "interface", "enum", "abstract"] as const;
export const FIELD_KEYS = ["pk", "fk", "uk", "null"] as const;
export const EDGE_ENDS = [
  "none",
  "one",
  "zero-or-one",
  "zero-or-many",
  "one-or-many",
  "triangle",
  "diamond",
  "diamond-filled",
  "arrow",
] as const;

export const EDGE_STYLES = ["sync", "async", "reply", "fail"] as const;
export const FRAGMENT_TYPES = ["alt", "opt", "loop", "par"] as const;
export const DIRECTIONS = ["right", "down"] as const;

export const DiagramKind = z.enum(DIAGRAM_KINDS);
export const NodeType = z.enum(NODE_TYPES);
export const EdgeStyle = z.enum(EDGE_STYLES);
export const Direction = z.enum(DIRECTIONS);
export const EdgeEnd = z.enum(EDGE_ENDS);

const Comments = z.array(z.string()).optional();

export const Field = z.object({
  comments: Comments,
  name: z.string().min(1),
  type: z.string().optional(),
  keys: z.array(z.enum(FIELD_KEYS)).optional(),
  note: z.string().optional(),
});

export const Node = z.object({
  comments: Comments,
  id: z.string().min(1),
  type: NodeType,
  label: z.string().optional(),
  parent: z.string().optional(),
  icon: z.string().optional(),
  implicit: z.boolean().optional(),
  attrs: z.record(z.string(), z.string()),
  fields: z.array(Field).optional(),
});

export const Edge = z.object({
  comments: Comments,
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
  style: EdgeStyle,
  ends: z.object({ from: EdgeEnd, to: EdgeEnd }).optional(),
  value: z.number().positive().optional(),
});

export const MessageStep = z.object({
  comments: Comments,
  kind: z.literal("message"),
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
  style: EdgeStyle,
});

export const NoteStep = z.object({
  comments: Comments,
  kind: z.literal("note"),
  over: z.array(z.string().min(1)).min(1),
  text: z.string(),
});

export type Step =
  | z.infer<typeof MessageStep>
  | z.infer<typeof NoteStep>
  | {
      comments?: string[] | undefined;
      kind: "fragment";
      type: (typeof FRAGMENT_TYPES)[number];
      branches: { guard?: string | undefined; steps: Step[] }[];
    };

export const Step: z.ZodType<Step> = z.lazy(() =>
  z.union([
    MessageStep,
    NoteStep,
    z.object({
      comments: Comments,
      kind: z.literal("fragment"),
      type: z.enum(FRAGMENT_TYPES),
      branches: z
        .array(z.object({ guard: z.string().optional(), steps: z.array(Step) }))
        .min(1),
    }),
  ]),
);

export const View = z.object({
  direction: Direction.optional(),
  show: z.array(z.string()).optional(),
  hide: z.array(z.string()).optional(),
});

export const Layout = z.object({
  pins: z.record(z.string(), z.object({ x: z.number(), y: z.number() })),
  ranks: z.array(z.array(z.string()).min(2)),
});

export const Document = z.object({
  version: z.literal(MODEL_VERSION),
  kind: DiagramKind,
  title: z.string().optional(),
  uses: z.array(z.string()),
  nodes: z.array(Node),
  edges: z.array(Edge),
  steps: z.array(Step).optional(),
  view: View.optional(),
  layout: Layout.optional(),
  chart: Chart.optional(),
  meta: z.record(z.string(), z.string()).optional(),
  comments: z
    .object({ top: Comments, head: Comments, layout: Comments, end: Comments })
    .optional(),
});

export type DiagramKind = z.infer<typeof DiagramKind>;
export type NodeType = z.infer<typeof NodeType>;
export type EdgeStyle = z.infer<typeof EdgeStyle>;
export type Direction = z.infer<typeof Direction>;
export type EdgeEnd = z.infer<typeof EdgeEnd>;
export type Field = z.infer<typeof Field>;
export type FieldKey = (typeof FIELD_KEYS)[number];
export type FragmentType = (typeof FRAGMENT_TYPES)[number];
export type Node = z.infer<typeof Node>;
export type Edge = z.infer<typeof Edge>;
export type View = z.infer<typeof View>;
export type Layout = z.infer<typeof Layout>;
export type Document = z.infer<typeof Document>;

export function documentJsonSchema(): unknown {
  return z.toJSONSchema(Document);
}
