import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { EditError, applyEdits, compile, editSource, layout } from "../src/index.ts";

describe("edit operations", () => {
  it("adds nodes into groups and connects them", () => {
    const source = 'model m\n\ngroup k "k8s" {\n  service api "API"\n}\nstore db "DB"\n';
    const result = editSource(source, [
      { op: "add_node", id: "worker", type: "worker", label: "Worker", parent: "k" },
      { op: "connect", from: "worker", to: "db", arrow: "->>", label: "writes" },
    ]);
    expect(result).toBe('model m\n\ngroup k "k8s" {\n  service api "API"\n  worker worker "Worker"\n}\nstore db "DB"\n\nworker ->> db "writes"\n');
  });

  it("renames everywhere the id appears", () => {
    const source = "sequence\n\nservice api\n\nclient -> api: GET\nalt ok\n  api --> client: 200\nend\nnote over api, client: cached\n";
    const result = editSource(source, [{ op: "rename", id: "api", to: "gateway" }]);
    expect(result).toBe("sequence\n\nservice gateway\n\nclient -> gateway: GET\nalt ok\n  gateway --> client: 200\nend\nnote over gateway, client: cached\n");
  });

  it("removes a node with its connections and references", () => {
    const source = "gantt\n\ntask a 1d\ntask b 2d after a\nmilestone m after a, b\n";
    expect(editSource(source, [{ op: "remove", id: "a" }])).toBe("gantt\n\ntask b 2d\nmilestone m after b\n");
  });

  it("adds columns and relations to a schema", () => {
    const source = "er\n\ntable users {\n  id uuid pk\n}\ntable orgs {\n  id uuid pk\n}\n";
    const result = editSource(source, [
      { op: "add_field", id: "users", field: "org_id uuid fk" },
      { op: "connect", from: "users", to: "orgs", arrow: "}o--||" },
    ]);
    expect(result).toContain("  org_id uuid fk\n");
    expect(result).toContain("users }o--|| orgs\n");
  });

  it("adds a topic under the right parent in a mind map", () => {
    const source = "mindmap\n\nroot\n  a\n    a1\n  b\n";
    const result = editSource(source, [{ op: "add_node", id: "a2", type: "topic", label: "a2", parent: "topic2" }]);
    expect(result).toBe("mindmap\n\nroot\n  a\n    a1\n    a2\n  b\n");
    expect(parse(result).doc.nodes.find((node) => node.label === "a2")?.parent).toBe("topic2");
  });

  it("explains a failed operation", () => {
    expect(() => editSource("flow\n\nstep a\n", [{ op: "remove", id: "missing" }])).toThrow(new EditError('operation 1 (remove): no node "missing" in this diagram; known ids: a'));
    expect(() => editSource("flow\n\nstep a\n", [{ op: "add_node", id: "t", type: "table" }])).toThrow(/not a node type in a flow/);
    expect(() => editSource("er\n\ntable a\ntable b\n", [{ op: "connect", from: "a", to: "b", arrow: "->" }])).toThrow(/not a er relation arrow/);
    expect(() => editSource("flow\n\nstep a\nstep b\n", [{ op: "disconnect", from: "a", to: "b" }])).toThrow(/nothing connects/);
  });
});

describe("pin edits", () => {
  it("pins and unpins nodes in graph diagrams", () => {
    const pinned = editSource("flow\na -> b", [{ op: "pin", id: "a", x: 10.6, y: 20 }]);
    expect(pinned).toBe("flow\n\na -> b\n\n@layout\npin a 11 20\n");
    expect(editSource(pinned, [{ op: "unpin", id: "a" }])).toBe("flow\n\na -> b\n");
    expect(editSource(pinned, [{ op: "unpin" }])).toBe("flow\n\na -> b\n");
  });

  it("refuses pins in kinds that are laid out automatically", () => {
    expect(() => editSource("sequence\na -> b: hi", [{ op: "pin", id: "a", x: 0, y: 0 }])).toThrow(/laid out automatically/);
    expect(() => editSource("flow\na -> b", [{ op: "pin", id: "zz", x: 0, y: 0 }])).toThrow(/no node "zz"/);
  });
});

describe("direction edits", () => {
  const flow = 'flow "Flow"\n# first step\nstep a "A"\nstep b "B"\na -> b "go"\n';

  it("sets the entry direction, compiles it and keeps entities and comments", async () => {
    const before = compile({ "flow.dg": flow }, "flow.dg");
    const source = editSource(flow, [{ op: "set_direction", direction: "right" }]);
    const after = compile({ "flow.dg": source }, "flow.dg");
    expect(after.ok).toBe(true);
    expect(after.doc.view?.direction).toBe("right");
    expect(source).toContain("direction right\n");
    expect(source).toContain("# first step\nstep a");
    expect(after.doc.nodes).toEqual(before.doc.nodes);
    expect(after.doc.edges.map(({ from, to, label }) => ({ from, to, label }))).toEqual([{ from: "a", to: "b", label: "go" }]);

    const down = await layout(before);
    const right = await layout(after);
    expect(down.height).toBeGreaterThan(down.width);
    expect(right.width).toBeGreaterThan(right.height);

    const reverted = editSource(source, [{ op: "set_direction", direction: "down" }]);
    expect(compile({ "flow.dg": reverted }, "flow.dg").doc.view?.direction).toBe("down");
  });

  it("supports record diagrams and keeps import paths and imported entities", async () => {
    const table = editSource("er\n\ntable users {\n  id uuid pk\n}\n", [{ op: "set_direction", direction: "down" }]);
    expect(table).toContain("direction down\n");
    expect(parse(table).diagnostics.filter((item) => item.severity === "error")).toEqual([]);

    const files = {
      "view.dg": 'architecture "Imported"\nuse ./system.dg\n# the view\n',
      "system.dg": "model shop\nservice api \"API\"\nstore db \"Database\"\napi -> db\n",
    };
    const source = editSource(files["view.dg"], [{ op: "set_direction", direction: "down" }]);
    expect(source).toContain("use ./system.dg\n");
    expect(source).toContain("direction down\n");
    const compiled = compile({ ...files, "view.dg": source }, "view.dg");
    expect(compiled.ok).toBe(true);
    expect(compiled.doc.view?.direction).toBe("down");
    expect(compiled.used.nodes.map((node) => node.id)).toEqual(["api", "db"]);
  });

  it("refuses kinds that are laid out automatically, invalid directions and failed batches", () => {
    expect(() => editSource("sequence\na -> b: hi", [{ op: "set_direction", direction: "right" }])).toThrow(/laid out automatically/);
    expect(() => editSource("mindmap\n\nroot\n  a\n", [{ op: "set_direction", direction: "down" }])).toThrow(/laid out automatically/);
    expect(() => editSource(flow, [{ op: "set_direction", direction: "left" as "right" }])).toThrow(/direction must be one of right, down/);
    expect(() => editSource(flow, [{ op: "set_direction", direction: "up" as "right" }])).toThrow(EditError);

    const doc = parse(flow).doc;
    const snapshot = structuredClone(doc);
    expect(() => applyEdits(doc, [
      { op: "set_direction", direction: "right" },
      { op: "set_direction", direction: "diagonal" as "right" },
    ])).toThrow(/operation 2 \(set_direction\)/);
    expect(doc).toEqual(snapshot);
  });

  it("refuses set_direction when the source has no header or a parse error", () => {
    const headerless = "use ./system.dg\n# the view\n";
    expect(() => editSource(headerless, [{ op: "set_direction", direction: "down" }])).toThrow(/operation 1 \(set_direction\): the source must parse without errors/);
    expect(() => editSource("flwo\nstep a\n", [{ op: "set_direction", direction: "down" }])).toThrow(/operation 1 \(set_direction\): the source must parse without errors/);
    expect(() => editSource(headerless, [{ op: "set_label", id: "missing", label: "x" }])).toThrow(/no node "missing"/);
  });

  it("exposes the edit engine through the browser-safe subpath", async () => {
    const subpath = await import("@dg/core/edit");
    expect(subpath.editSource(flow, [{ op: "set_direction", direction: "right" }])).toBe(editSource(flow, [{ op: "set_direction", direction: "right" }]));
    expect(subpath.EditError).toBe(EditError);
    expect(subpath.applyEdits).toBe(applyEdits);
  });
});
