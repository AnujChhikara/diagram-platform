import { describe, expect, it } from "vitest";
import { parse } from "../src/index.ts";
import { exampleResolver } from "./helpers.ts";

function codes(source: string, resolve = exampleResolver) {
  return parse(source, { resolve }).diagnostics.map((item) => `${item.line}:${item.column} ${item.code}`);
}

describe("diagnostics", () => {
  it("reports an unknown node from the used model with a fix", () => {
    const { diagnostics } = parse("sequence\nuse ./system.dg\ncheckout -> redsi: GET", { resolve: exampleResolver });
    expect(diagnostics).toEqual([
      {
        code: "E104",
        severity: "error",
        message: 'unknown node "redsi"; did you mean "redis"?',
        line: 3,
        column: 13,
        fix: { line: 3, column: 13, endColumn: 18, text: "redis" },
      },
    ]);
  });

  it("skips reference checks when a used file has no resolver", () => {
    expect(parse("sequence\nuse ./system.dg\nx -> y: hi").diagnostics).toEqual([]);
  });

  it("reports a file that cannot be loaded", () => {
    expect(codes("architecture\nuse ./missing.dg", () => undefined)).toEqual(["2:5 E113"]);
  });

  it("fixes a misspelt header and keeps going", () => {
    const { doc, diagnostics } = parse("sequnce \"T\"\na -> b: hi");
    expect(diagnostics.map((item) => [item.code, item.fix?.text])).toEqual([["E101", "sequence"]]);
    expect(doc.kind).toBe("sequence");
    expect(doc.steps).toHaveLength(1);
  });

  it("reports a missing header", () => {
    expect(codes("step a\nstep b")).toEqual(["1:1 E101"]);
  });

  it("warns about a likely typo instead of silently creating a node", () => {
    const { doc, diagnostics } = parse("flow\nstep review\nreveiw -> done");
    expect(diagnostics.map((item) => [item.code, item.fix?.text])).toEqual([["W201", "review"]]);
    expect(doc.nodes.map((node) => node.id)).toEqual(["review", "reveiw", "done"]);
  });

  it("reports duplicate ids", () => {
    expect(codes("flow\nstep a\nstep a")).toEqual(["3:6 E103"]);
  });

  it("reports unclosed groups and fragments", () => {
    expect(codes("model m\ngroup g {\nservice a")).toEqual(["2:1 E105"]);
    expect(codes("sequence\nalt x\na -> b")).toEqual(["2:1 E105"]);
  });

  it("reports stray closers", () => {
    expect(codes("model m\n}")).toEqual(["2:1 E106"]);
    expect(codes("sequence\nend")).toEqual(["2:1 E106"]);
    expect(codes("sequence\nopt x\nelse\nend")).toEqual(["3:1 E106"]);
  });

  it("rejects node types that do not belong to the diagram kind", () => {
    expect(codes("sequence\ndecision d")).toEqual(["2:1 E109"]);
    expect(codes("flow\nstore s")).toEqual(["2:1 E109"]);
    expect(codes("flow\nalt x")).toEqual(["2:1 E109"]);
    expect(codes("sequence\ndirection right")).toEqual(["2:1 E109"]);
  });

  it("suggests a direction", () => {
    const { diagnostics } = parse("flow\ndirection rigth");
    expect(diagnostics.map((item) => [item.code, item.fix?.text])).toEqual([["E108", "right"]]);
  });

  it("suggests a statement keyword", () => {
    const { diagnostics } = parse("flow\nsetp a");
    expect(diagnostics.map((item) => [item.code, item.fix?.text])).toEqual([["E102", "step"]]);
  });

  it("reports lexer errors with positions", () => {
    expect(codes('flow\nstep a "open')).toEqual(["2:8 E002"]);
    expect(codes("flow\nstep a?")).toEqual(["2:7 E001"]);
  });

  it("reports layout mistakes", () => {
    expect(codes("flow\nstep a\n@layout\npin a x 1")).toEqual(["4:1 E110"]);
    expect(codes("flow\nstep a\n@layout\nrank same a")).toEqual(["4:1 E110"]);
    expect(codes("flow\nstep a\n@layout\nstep b")).toEqual(["4:1 E110"]);
    expect(codes("flow\nstep a\n@layout\npin b 1 1")).toEqual(["4:5 E104"]);
  });

  it("reports unknown ids in show", () => {
    expect(codes("architecture\nuse ./system.dg\nshow api, redsi")).toEqual(["3:11 E104"]);
  });

  it("reports bad attributes", () => {
    expect(codes("model m\nservice a icon=")).toEqual(["2:11 E107"]);
    expect(codes("model m\nservice a k=1 k=2")).toEqual(["2:15 E107"]);
  });

  it("keeps reporting after a bad line", () => {
    expect(codes("flow\nstep a?\nstep a\nstep a")).toEqual(["2:7 E001", "4:6 E103"]);
  });
});

describe("messages the eval agent asked for", () => {
  it("suggests -> for arrows from other tools", () => {
    expect(parse("flow\nok => ship").diagnostics[0]).toMatchObject({ code: "E112", fix: { text: "->", column: 4, endColumn: 6 } });
  });

  it("explains that columns are NOT NULL by default and offers to remove notnull", () => {
    expect(parse("er\ntable t {\n  id uuid notnull\n}").diagnostics[0]).toMatchObject({ code: "E107", fix: { text: "" } });
  });

  it("does not report a task with a bad duration as unknown later on", () => {
    expect(parse('gantt\ntask move "Move"\ntask b "B" 2d after move').diagnostics.map((item) => item.code)).toEqual(["E115"]);
  });
});

describe("gantt problems are reported together", () => {
  it("reports a bad date, a missing duration, a milestone duration and the loop at once", () => {
    const { diagnostics } = parse('gantt\nstart 2026-13-01\ntask a "A" 3d\ntask m "M" after a, v\ntask v "V" 2d after m\nmilestone d "D" 1d after v');
    expect(diagnostics.map((item) => item.code)).toEqual(["E115", "E115", "E115", "E116"]);
    expect(diagnostics[0]!.message).toContain("not a real date");
  });
});
