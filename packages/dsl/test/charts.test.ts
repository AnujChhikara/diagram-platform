import { describe, expect, it } from "vitest";
import { ICONS } from "@dg/model";
import { format, parse, print } from "../src/index.ts";

describe("icons", () => {
  it("keeps known icons and warns about unknown ones with a fix", () => {
    const { doc, diagnostics } = parse("architecture\nservice a icon=aws-lamda\nstore b icon=postgres");
    expect(doc.nodes.map((node) => node.icon)).toEqual(["aws-lamda", "postgres"]);
    expect(diagnostics).toEqual([
      {
        code: "W202",
        severity: "warning",
        message: 'unknown icon "aws-lamda"; did you mean "aws-lambda"?',
        line: 2,
        column: 16,
        fix: { line: 2, column: 16, endColumn: 25, text: "aws-lambda" },
      },
    ]);
  });

  it("covers every major provider", () => {
    const providers = new Set(Object.values(ICONS).map((icon) => icon.provider));
    expect([...providers].sort()).toEqual(["aws", "azure", "gcp", "generic", "k8s", "tech"]);
    expect(Object.keys(ICONS).length).toBeGreaterThan(120);
  });
});

describe("quadrant charts", () => {
  it("reads axes, quadrants in either naming and points", () => {
    const { doc, diagnostics } = parse('quadrant\nx-axis Low --> High\nquadrant-2 Quick wins\nbottom-right Skip\nPoint A: [0.3, 0.6]\n"top-left": 0.1, 0.2');
    expect(diagnostics).toEqual([]);
    expect(doc.meta).toEqual({ xLow: "Low", xHigh: "High", topLeft: "Quick wins", bottomRight: "Skip" });
    expect(doc.nodes.map((node) => [node.label, node.attrs.x, node.attrs.y])).toEqual([
      ["Point A", "0.3", "0.6"],
      ["top-left", "0.1", "0.2"],
    ]);
    expect(print(doc)).toBe('quadrant\nx-axis Low -> High\n\ntop-left Quick wins\nbottom-right Skip\n\nPoint A: 0.3, 0.6\n"top-left": 0.1, 0.2\n');
  });

  it("rejects points off the chart and suggests keywords", () => {
    const { diagnostics } = parse("quadrant\nfoo: 2, 0.3\nx-axs a");
    expect(diagnostics.map((item) => [item.code, item.line, item.fix?.text])).toEqual([
      ["E115", 2, undefined],
      ["E102", 3, "x-axis"],
    ]);
  });
});

describe("Sankey diagrams", () => {
  it("creates stages from names and keeps amounts", () => {
    const { doc, diagnostics } = parse('sankey\nunit GB\nWeb app -> "API: v2": 1,200\n"API: v2" -> Store: 1200.5');
    expect(diagnostics).toEqual([]);
    expect(doc.nodes.map((node) => [node.id, node.label])).toEqual([
      ["web_app", "Web app"],
      ["api_v2", "API: v2"],
      ["store", "Store"],
    ]);
    expect(doc.edges.map((edge) => [edge.from, edge.to, edge.value])).toEqual([
      ["web_app", "api_v2", 1200],
      ["api_v2", "store", 1200.5],
    ]);
    expect(format('sankey\nunit GB\nWeb app -> "API: v2": 1,200').text).toBe('sankey\nunit GB\n\nWeb app -> "API: v2": 1200\n');
  });

  it("rejects bad amounts, self flows and loops", () => {
    const codes = (source: string): string[] => parse(source).diagnostics.map((item) => item.code);
    expect(codes("sankey\nA -> B: -1")).toEqual(["E115"]);
    expect(codes("sankey\nA -> B: lots")).toEqual(["E115"]);
    expect(codes("sankey\nA -> A: 1")).toEqual(["E115"]);
    expect(codes("sankey\nA -> B: 1\nB -> A: 1")).toEqual(["E116"]);
    expect(codes("sankey\njust words")).toEqual(["E102"]);
  });

  it("treats a stage named unit as a name, not the unit line", () => {
    const { doc } = parse("sankey\nunit x -> C: 3");
    expect(doc.meta).toBeUndefined();
    expect(print(doc)).toBe('sankey\n\n"unit x" -> C: 3\n');
  });
});

describe("Venn diagrams", () => {
  it("reads sets and region text, creating undeclared sets", () => {
    const { doc, diagnostics } = parse('venn\nset a "Alpha"\na & b: both\nb: only b');
    expect(diagnostics).toEqual([]);
    expect(doc.nodes.map((node) => [node.id, node.type, node.label, node.attrs.sets])).toEqual([
      ["a", "set", "Alpha", undefined],
      ["overlap1", "overlap", "both", "a,b"],
      ["overlap2", "overlap", "only b", "b"],
      ["b", "set", undefined, undefined],
    ]);
    expect(print(doc)).toBe('venn\n\nset a "Alpha"\n\na & b: both\nb: only b\n');
  });

  it("allows at most three sets and each set once per region", () => {
    expect(parse("venn\na & b: x\nc & d: y").diagnostics.map((item) => item.code)).toEqual(["E115"]);
    expect(parse("venn\na & a: x").diagnostics.map((item) => item.code)).toEqual(["E115"]);
  });
});
