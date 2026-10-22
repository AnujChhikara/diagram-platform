import { describe, expect, it } from "vitest";
import { format, parse } from "../src/index.ts";

function codes(source: string): string[] {
  return parse(source).diagnostics.map((item) => `${item.line}:${item.column} ${item.code}`);
}

describe("er diagrams", () => {
  it("reads tables, columns and keys", () => {
    const { doc, diagnostics } = parse('er\ntable users "Users" {\n  id uuid pk\n  org_id uuid fk\n  email text uk null "login"\n  nickname\n}');
    expect(diagnostics).toEqual([]);
    expect(doc.nodes[0]!.fields).toEqual([
      { name: "id", type: "uuid", keys: ["pk"] },
      { name: "org_id", type: "uuid", keys: ["fk"] },
      { name: "email", type: "text", keys: ["uk", "null"], note: "login" },
      { name: "nickname" },
    ]);
  });

  it("reads crow's foot cardinality on both ends", () => {
    const { doc } = parse("er\na ||--o{ b : owns\nc }|..|| d");
    expect(doc.edges.map((edge) => [edge.ends, edge.style, edge.label])).toEqual([
      [{ from: "one", to: "zero-or-many" }, "sync", "owns"],
      [{ from: "one-or-many", to: "one" }, "reply", undefined],
    ]);
  });

  it("formats a loose relation into canonical form", () => {
    expect(format("er\ntable a\ntable b\na ||--o{ b: owns").text).toBe('er\n\ntable a\ntable b\n\na ||--o{ b "owns"\n');
  });

  it("suggests a column key", () => {
    const { diagnostics } = parse("er\ntable t {\n  id uuid pkk\n}");
    expect(diagnostics.map((item) => [item.code, item.fix?.text])).toEqual([["E107", "pk"]]);
  });

  it("reports a table that is never closed", () => {
    expect(codes("er\ntable t {\n  id uuid")).toEqual(["2:1 E105"]);
  });
});

describe("class diagrams", () => {
  it("keeps members as written", () => {
    const { doc } = parse("class\nclass Order {\n  +id: UUID\n  +pay(m: Method): Receipt\n}");
    expect(doc.nodes[0]!.fields).toEqual([{ name: "+id: UUID" }, { name: "+pay(m: Method): Receipt" }]);
  });

  it("reads UML relations in both directions", () => {
    const { doc } = parse("class\nA --|> B\nB <|-- C\nD ..|> E\nF *-- G\nH o-- I\nJ --> K\nL ..> M\nN -- O");
    expect(doc.edges.map((edge) => `${edge.ends!.from}/${edge.ends!.to}/${edge.style}`)).toEqual([
      "none/triangle/sync",
      "triangle/none/sync",
      "none/triangle/reply",
      "diamond-filled/none/sync",
      "diamond/none/sync",
      "none/arrow/sync",
      "none/arrow/reply",
      "none/none/sync",
    ]);
    expect(format("class\nB <|-- C").text).toBe("class\n\nB <|-- C\n");
  });

  it("rejects ER tables in a class diagram", () => {
    expect(codes("class\ntable t")).toEqual(["2:1 E109"]);
  });
});

describe("mind maps", () => {
  it("builds the tree from indentation and accepts Markdown bullets", () => {
    const { doc } = parse("mindmap\nroot\n  - a\n    - a1\n  - b\n\tc");
    expect(doc.nodes.map((node) => [node.label, node.parent])).toEqual([
      ["root", undefined],
      ["a", "topic1"],
      ["a1", "topic2"],
      ["b", "topic1"],
      ["c", "topic1"],
    ]);
  });

  it("prints a canonical two-space tree", () => {
    expect(format("mindmap\nroot\n    a\n        a1\n    b").text).toBe("mindmap\n\nroot\n  a\n    a1\n  b\n");
  });
});

describe("gantt charts", () => {
  it("reads the start date, sections and timing", () => {
    const { doc, diagnostics } = parse('gantt\nstart 2026-11-02\nsection Build\ntask a "A" 2w\ntask b 3d after a on 2026-11-20\nmilestone m after a, b');
    expect(diagnostics).toEqual([]);
    expect(doc.meta).toEqual({ start: "2026-11-02" });
    expect(doc.nodes.map((node) => [node.id, node.type, node.parent, node.attrs])).toEqual([
      ["section1", "section", undefined, {}],
      ["a", "task", "section1", { duration: "2w" }],
      ["b", "task", "section1", { duration: "3d", after: "a", on: "2026-11-20" }],
      ["m", "milestone", "section1", { after: "a,b" }],
    ]);
  });

  it("needs a duration on tasks and none on milestones", () => {
    expect(codes("gantt\ntask a")).toEqual(["2:6 E115"]);
    expect(codes("gantt\nmilestone m 2d")).toEqual(["2:13 E115"]);
  });

  it("checks dates", () => {
    expect(codes("gantt\nstart 2026-02-30")).toEqual(["2:7 E115"]);
  });

  it("reports unknown dependencies with a fix", () => {
    const { diagnostics } = parse("gantt\ntask design 2d\ntask build 3d after desgin");
    expect(diagnostics.map((item) => [item.code, item.fix?.text, item.column])).toEqual([["E104", "design", 21]]);
  });

  it("reports a dependency loop", () => {
    expect(codes("gantt\ntask a 1d after b\ntask b 1d after a")).toEqual(["2:6 E116"]);
  });
});
