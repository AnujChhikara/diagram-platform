import { describe, expect, it } from "vitest";
import { parse, print } from "../src/index.ts";

const FLOW = 'flow "Deploy"\ndirection right\n\nstart s "Start"\nend e "End"\ns -> e\n';

const WITH_COLORS = `${FLOW}colors {
  background "#ffffff"
  nodeFill "#eef2ff"
  nodeStroke "#4c5bd4"
  tone1 "#4c5bd4"
  tone2 "#f9e6ec" "#c2416b"
}
`;

describe("colors block", () => {
  it("parses slots into doc.colors", () => {
    const { doc, diagnostics } = parse(WITH_COLORS);
    expect(diagnostics).toEqual([]);
    expect(doc.colors).toEqual({
      background: "#ffffff",
      nodeFill: "#eef2ff",
      nodeStroke: "#4c5bd4",
      tone1: { strong: "#4c5bd4" },
      tone2: { soft: "#f9e6ec", strong: "#c2416b" },
    });
  });

  it("accepts 3-digit hex and keeps the exact strings", () => {
    const { doc } = parse(`${FLOW}colors {\n  nodeStroke "#4c5"\n  text "#fff"\n}\n`);
    expect(doc.colors?.nodeStroke).toBe("#4c5");
    expect(doc.colors?.text).toBe("#fff");
  });

  it("round-trips through print and parse", () => {
    const { doc } = parse(WITH_COLORS);
    const again = parse(print(doc));
    expect(again.diagnostics).toEqual([]);
    expect(again.doc.colors).toEqual(doc.colors);
    expect(print(again.doc)).toBe(print(doc));
  });

  it("works for every diagram kind", () => {
    for (const source of [
      'sequence "S"\ncolors {\n  nodeStroke "#123456"\n}\nperson a "A"\nb -> a',
      'er "O"\ncolors {\n  nodeStroke "#123456"\n}\ntable orgs "Organisations" {\n  id uuid pk\n}',
      'mindmap "M"\ncolors {\n  nodeStroke "#123456"\n}\ndg\n  Language',
    ]) {
      const { doc, diagnostics } = parse(source);
      expect(diagnostics).toEqual([]);
      expect(doc.colors?.nodeStroke).toBe("#123456");
    }
  });

  it("reports unknown slots with a suggestion", () => {
    const { diagnostics } = parse(`${FLOW}colors {\n  nodsFill "#123456"\n}\n`);
    expect(diagnostics.map((d) => [d.code, d.message])).toContainEqual(["E102", 'unknown colour slot "nodsFill"; did you mean "nodeFill"?']);
  });

  it("rejects non-hex values", () => {
    const { diagnostics } = parse(`${FLOW}colors {\n  nodeFill red\n}\n`);
    expect(diagnostics.map((d) => d.code)).toEqual(["E111"]);
    const hex = parse(`${FLOW}colors {\n  nodeFill "#ff00zz"\n}\n`);
    expect(hex.diagnostics.map((d) => [d.code, d.message])).toContainEqual(["E115", '"#ff00zz" is not a hex colour like "#4c5bd4"']);
  });

  it("rejects duplicates, third values and extra values on simple slots", () => {
    const duplicate = parse(`${FLOW}colors {\n  nodeFill "#123456"\n  nodeFill "#123456"\n}\n`);
    expect(duplicate.diagnostics.map((d) => [d.code, d.message])).toContainEqual(["E107", 'duplicate colour slot "nodeFill"']);
    const third = parse(`${FLOW}colors {\n  tone1 "#fff" "#00f" "#f00"\n}\n`);
    expect(third.diagnostics.map((d) => [d.code, d.message])).toContainEqual(["E112", "at most two colours (soft, then strong)"]);
    const tooMany = parse(`${FLOW}colors {\n  background "#fff" "#00f"\n}\n`);
    expect(tooMany.diagnostics.map((d) => [d.code, d.message])).toContainEqual(["E112", '"background" takes one colour']);
  });

  it("requires the braces and closes on a bare }", () => {
    const { diagnostics } = parse(`${FLOW}colors\n`);
    expect(diagnostics.map((d) => [d.code, d.message])).toContainEqual(["E112", 'expected "{" after colors']);
  });
});
