import { describe, expect, it } from "vitest";
import { DIAGRAM_KINDS, KINDS, NODE_INFO, NODE_TYPES } from "@dg/model";
import { format, parse, print } from "../src/index.ts";

describe("kind registry", () => {
  it("describes every kind and every node type", () => {
    expect(Object.keys(KINDS).sort()).toEqual([...DIAGRAM_KINDS].sort());
    expect(Object.keys(NODE_INFO).sort()).toEqual([...NODE_TYPES].sort());
    for (const spec of Object.values(KINDS)) {
      expect(spec.nodeTypes).toContain(spec.implicitType);
      for (const container of spec.containers) expect(spec.nodeTypes).toContain(container);
    }
  });

  it.each(Object.values(KINDS))("parses and round-trips the $name example", (spec) => {
    const { doc, diagnostics } = parse(spec.example);
    expect(diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(doc.kind).toBe(spec.kind);
    const printed = print(doc);
    expect(print(parse(printed).doc)).toBe(printed);
  });
});

describe("state machines", () => {
  it("turns [*] into start and end states, scoped to nested states", () => {
    const { doc } = parse("state\nstate busy {\n  [*] -> working\n  working -> [*]\n}\n[*] -> idle\nidle -> busy: go\nbusy -> [*]");
    const byId = new Map(doc.nodes.map((node) => [node.id, node]));
    expect(byId.get("__start")?.type).toBe("initial");
    expect(byId.get("__end")?.type).toBe("final");
    expect(byId.get("busy__start")).toMatchObject({ type: "initial", parent: "busy" });
    expect(byId.get("working")).toMatchObject({ parent: "busy", implicit: true });
    expect(format("state\n[*]->a\na->[*]").text).toBe("state\n\n[*] -> a\na -> [*]\n");
  });
});

describe("swimlanes", () => {
  it("keeps steps inside their lanes", () => {
    const source = 'swimlane\n\nlane a "A" {\n  step x\n}\nlane b "B" {\n  step y\n}\n\nx -> y\n';
    expect(format(source).text).toBe(source);
    expect(parse(source).doc.nodes.map((node) => [node.id, node.parent])).toEqual([
      ["a", undefined],
      ["x", "a"],
      ["b", undefined],
      ["y", "b"],
    ]);
  });

  it("rejects a lane outside a swimlane diagram", () => {
    expect(parse("flow\nlane a").diagnostics[0]?.code).toBe("E109");
  });
});

describe("timelines", () => {
  it("reads periods with colons or quotes, and sections", () => {
    const { doc } = parse('timeline\n2019: Founded\n2021 Q3 "Series A: led by X"\nsection Later\n10:30: Deploy');
    expect(doc.nodes.map((node) => [node.type, node.attrs.when, node.label, node.parent])).toEqual([
      ["event", "2019", "Founded", undefined],
      ["event", "2021 Q3", "Series A: led by X", undefined],
      ["section", undefined, "Later", undefined],
      ["event", "10:30", "Deploy", "section1"],
    ]);
  });

  it("explains a line it cannot read", () => {
    expect(parse("timeline\njust words").diagnostics[0]).toMatchObject({ code: "E102" });
  });
});

describe("org charts and C4", () => {
  it("builds the reporting tree", () => {
    const { doc } = parse("orgchart\nA, CEO\n  B, CTO\n    Team");
    expect(doc.nodes.map((node) => [node.type, node.label, node.parent])).toEqual([
      ["member", "A, CEO", undefined],
      ["member", "B, CTO", "member1"],
      ["member", "Team", "member2"],
    ]);
  });

  it("keeps C4 technology and descriptions", () => {
    const { doc } = parse('c4\nboundary s "Shop" {\n  container api "API" tech=Go desc="Orders"\n}');
    expect(doc.nodes[1]).toMatchObject({ type: "container", parent: "s", attrs: { tech: "Go", desc: "Orders" } });
  });
});
