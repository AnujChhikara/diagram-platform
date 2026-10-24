import { z } from "zod";
import { ChartSeries } from "@dg/model";
export const operationSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set_series"), series: ChartSeries }).describe("Replace or add chart data by stable series ID; other series/comments are preserved"),
  z.object({
    op: z.literal("add_node"),
    id: z.string(),
    type: z.string().describe("Node type allowed in this kind, e.g. service, step, table, class, topic, task"),
    label: z.string().optional(),
    parent: z.string().optional().describe("Group, section or parent topic id"),
    attrs: z.record(z.string(), z.string()).optional().describe("e.g. {duration: \"3d\", after: \"a,b\"} for gantt tasks"),
  }),
  z.object({ op: z.literal("remove"), id: z.string() }),
  z.object({ op: z.literal("rename"), id: z.string(), to: z.string() }),
  z.object({ op: z.literal("set_label"), id: z.string(), label: z.string() }),
  z.object({ op: z.literal("set_attr"), id: z.string(), key: z.string(), value: z.string().optional().describe("Omit to remove the attribute") }),
  z.object({
    op: z.literal("connect"),
    from: z.string(),
    to: z.string(),
    arrow: z.string().optional().describe("->, ->>, -->, -x; er: ||--o{ etc.; class: --|>, ..|>, *--, o--, -->"),
    label: z.string().optional(),
  }),
  z.object({ op: z.literal("disconnect"), from: z.string(), to: z.string() }),
  z.object({ op: z.literal("add_field"), id: z.string(), field: z.string().describe('Table column like "email text uk" or class member like "+pay(): Receipt"') }),
  z.object({ op: z.literal("remove_field"), id: z.string(), name: z.string() }),
  z.object({ op: z.literal("pin"), id: z.string(), x: z.number(), y: z.number() }).describe("Fix a node's top-left corner (or a group's) at x, y in layout units; graph kinds only. render_diagram returns each node's current position"),
  z.object({ op: z.literal("unpin"), id: z.string().optional().describe("Omit to remove every pin") }),
  z.object({ op: z.literal("set_direction"), direction: z.enum(["right", "down"]).describe("Flow direction for layered kinds; other kinds refuse it") }),
]);
