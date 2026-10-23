import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { capabilityFor, type Document } from "@dg/model";
import { exportMermaid, importMermaid } from "../src/index.ts";

const EXAMPLES = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples");
const NATIVE = new Set(["flow", "sequence", "er", "class", "state", "mindmap", "gantt", "timeline", "quadrant", "sankey"]);

function shape(doc: Document) {
  const nodes = doc.nodes
    .filter((node) => !node.implicit && node.type !== "initial" && node.type !== "final")
    .map((node) => [node.type === "topic" || node.type === "event" ? node.type : node.id, node.label ?? node.id]);
  const edges = doc.edges.map((edge) => [edge.from.replace(/.*__/, "__"), edge.to.replace(/.*__/, "__"), edge.label ?? ""]);
  return { title: doc.title, nodes, edges, steps: doc.steps?.length ?? 0 };
}

describe.each(readdirSync(EXAMPLES).filter((name) => name.endsWith(".dg")).sort())("Mermaid export of %s", (name) => {
  const doc = parse(readFileSync(join(EXAMPLES, name), "utf8")).doc;

  it("exports supported examples or explains unsupported interchange", () => {
    if(capabilityFor(doc.kind).mermaidExport === "unsupported"){
      expect(()=>exportMermaid(doc)).toThrow(/not supported/);return;
    }
    const exported = exportMermaid(doc);
    const back = importMermaid(exported.mermaid);
    expect(back.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(back.kind).toBe(NATIVE.has(doc.kind) ? doc.kind : "flow");
    expect(back.warnings).toEqual([]);
  });

  it.runIf(NATIVE.has(doc.kind))("keeps nodes, labels and connections through a round trip", () => {
    const back = parse(importMermaid(exportMermaid(doc).mermaid).source).doc;
    expect(shape(back)).toEqual(shape(doc));
  });
});

describe("Mermaid export details", () => {
  it("writes sequence arrows, blocks and notes", () => {
    const { mermaid } = exportMermaid(parse('sequence "Login"\nperson u "User"\nu -> api: POST\nalt ok\n  api --> u: 200\nelse\n  api -x u: 401\nend\nnote over api: logs\napi ->> q: event').doc);
    expect(mermaid).toBe(
      "---\ntitle: \"Login\"\n---\nsequenceDiagram\n  actor u as User\n  u->>api: POST\n  alt ok\n    api-->>u: 200\n  else\n    api-xu: 401\n  end\n  Note over api: logs\n  api-)q: event\n",
    );
  });

  it("writes crow's foot ends and column keys", () => {
    const { mermaid, warnings } = exportMermaid(parse('er\ntable a {\n  id uuid pk\n  b_id uuid fk\n  note\n}\ntable b\na }o--|| b "belongs to"').doc);
    expect(mermaid).toContain("    uuid b_id FK\n    string note\n");
    expect(mermaid).toContain('a }o--|| b : "belongs to"');
    expect(warnings).toEqual(['a.note: Mermaid needs a column type; used "string"']);
  });

  it("says what a lossy export leaves behind", () => {
    const { mermaid, warnings } = exportMermaid(parse('c4\ncontainer api "API" tech=Go\nstore db "DB"\napi -> db "SQL"').doc);
    expect(mermaid).toContain('api["API<br>[Go]"]');
    expect(mermaid).toContain('db[("DB")]');
    expect(warnings[0]).toContain("C4 becomes a flowchart");
  });

  it("quotes titles so YAML front matter stays valid", () => {
    const { mermaid } = exportMermaid(parse('flow "Shop: containers"\na -> b').doc);
    expect(mermaid.startsWith('---\ntitle: "Shop: containers"\n---\n')).toBe(true);
    expect(importMermaid(mermaid).source.startsWith('flow "Shop: containers"')).toBe(true);
  });

  it("escapes quotes in labels", () => {
    expect(exportMermaid(parse('flow\nstep a "say \\"hi\\""').doc).mermaid).toContain('a["say #quot;hi#quot;"]');
  });
});
