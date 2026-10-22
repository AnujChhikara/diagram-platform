import { describe, expect, it } from "vitest";
import { Document, documentJsonSchema, emptyDocument, nextEdgeId } from "../src/index.ts";

describe("model", () => {
  it("accepts an empty document of every kind", () => {
    for (const kind of ["model", "flow", "sequence", "architecture"] as const) {
      expect(() => Document.parse(emptyDocument(kind))).not.toThrow();
    }
  });

  it("rejects an unknown node type", () => {
    const doc = { ...emptyDocument("flow"), nodes: [{ id: "a", type: "blob", attrs: {} }] };
    expect(() => Document.parse(doc)).toThrow();
  });

  it("accepts nested fragments", () => {
    const doc = {
      ...emptyDocument("sequence"),
      steps: [
        {
          kind: "fragment",
          type: "alt",
          branches: [{ guard: "ok", steps: [{ kind: "message", from: "a", to: "b", style: "sync" }] }, { steps: [] }],
        },
      ],
    };
    expect(() => Document.parse(doc)).not.toThrow();
  });

  it("derives edge ids from existing edges", () => {
    const edges = [{ id: "a->b#1", from: "a", to: "b", style: "sync" as const }];
    expect(nextEdgeId(edges, "a", "b")).toBe("a->b#2");
    expect(nextEdgeId(edges, "b", "a")).toBe("b->a#1");
  });

  it("exports a JSON schema", () => {
    const schema = documentJsonSchema() as { type: string; properties: Record<string, unknown> };
    expect(schema.type).toBe("object");
    expect(Object.keys(schema.properties)).toContain("nodes");
  });
});
