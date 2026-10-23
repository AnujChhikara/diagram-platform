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

/** A colour literal: 3- or 6-digit hex, in a quoted string at the source level. */
export const HEX_COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

const Colour = z.string().regex(HEX_COLOUR);

/** Diagram-owned slots of the render palette. Slots left out keep the theme's value. */
export const COLOUR_SLOTS = [
  "background",
  "text",
  "muted",
  "line",
  "lifeline",
  "nodeFill",
  "nodeStroke",
  "noteFill",
  "noteStroke",
  "fragmentStroke",
  "tabFill",
  "groupFill",
  "groupStroke",
  "terminalFill",
  "terminalStroke",
  "recordHead",
  "grid",
  "onSolid",
  "laneHead",
] as const;

export const TONE_SLOTS = ["tone1", "tone2", "tone3", "tone4", "tone5", "tone6"] as const;

/** One accent colour: `strong` is required, `soft` defaults to a wash of `strong` over the background. */
export const ToneSpec = z.object({
  soft: Colour.optional(),
  strong: Colour,
});

export const PaletteSpec = z.object({
  background: Colour.optional(),
  text: Colour.optional(),
  muted: Colour.optional(),
  line: Colour.optional(),
  lifeline: Colour.optional(),
  nodeFill: Colour.optional(),
  nodeStroke: Colour.optional(),
  noteFill: Colour.optional(),
  noteStroke: Colour.optional(),
  fragmentStroke: Colour.optional(),
  tabFill: Colour.optional(),
  groupFill: Colour.optional(),
  groupStroke: Colour.optional(),
  terminalFill: Colour.optional(),
  terminalStroke: Colour.optional(),
  recordHead: Colour.optional(),
  grid: Colour.optional(),
  onSolid: Colour.optional(),
  laneHead: Colour.optional(),
  tone1: ToneSpec.optional(),
  tone2: ToneSpec.optional(),
  tone3: ToneSpec.optional(),
  tone4: ToneSpec.optional(),
  tone5: ToneSpec.optional(),
  tone6: ToneSpec.optional(),
});

export const PaletteSpecName = z.union([z.enum(COLOUR_SLOTS), z.enum(TONE_SLOTS)]);

export type PaletteSlotName = z.infer<typeof PaletteSpecName>;
export type PaletteSpec = z.infer<typeof PaletteSpec>;
export type PaletteSlotSpec = { soft?: string; strong: string };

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
  colors: PaletteSpec.optional(),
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
