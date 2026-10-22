import { describe, expect, it } from "vitest";
import { Document } from "@dg/model";
import { format, parse, print } from "../src/index.ts";
import { exampleNames, exampleResolver, readExample } from "./helpers.ts";

describe.each(exampleNames())("example %s", (name) => {
  const source = readExample(name);

  it("parses without diagnostics", () => {
    expect(parse(source, { resolve: exampleResolver }).diagnostics).toEqual([]);
  });

  it("produces a model that passes the schema", () => {
    expect(() => Document.parse(parse(source, { resolve: exampleResolver }).doc)).not.toThrow();
  });

  it("is already in canonical form", () => {
    expect(format(source, { resolve: exampleResolver }).text).toBe(source);
  });

  it("round-trips through print and parse", () => {
    const doc = parse(source).doc;
    expect(parse(print(doc)).doc).toEqual(doc);
  });
});

describe("canonical printing", () => {
  it("normalises spacing, labels and attribute order", () => {
    const source = [
      "# admission",
      'flow   "Admit"',
      "step   b   \"B\"  z=1 icon=box a=\"two words\"",
      "a->b: yes",
      "",
      "direction down",
    ].join("\n");
    expect(format(source).text).toBe(
      ["# admission", 'flow "Admit"', "direction down", "", 'step b "B" icon=box a="two words" z=1', "", 'a -> b "yes"', ""].join("\n"),
    );
  });

  it("prints nested fragments with par branches as and", () => {
    const source = [
      "sequence",
      "loop every turn",
      "  par",
      "    a ->> b: check",
      "  else",
      "    a ->> c: observe",
      "  end",
      "end",
    ].join("\n");
    const text = format(source).text!;
    expect(text).toContain("  and\n    a ->> c: observe");
    expect(parse(text).doc).toEqual(parse(source).doc);
  });

  it("keeps implicit nodes out of the printed text", () => {
    const doc = parse("flow\na -> b\nb -> c").doc;
    expect(doc.nodes.map((node) => [node.id, node.type, node.implicit])).toEqual([
      ["a", "step", true],
      ["b", "step", true],
      ["c", "step", true],
    ]);
    expect(print(doc)).toBe("flow\n\na -> b\nb -> c\n");
  });

  it("gives repeated edges stable ids", () => {
    const doc = parse("model m\nservice a\nservice b\na -> b\na ->> b\nb -> a").doc;
    expect(doc.edges.map((edge) => edge.id)).toEqual(["a->b#1", "a->b#2", "b->a#1"]);
  });

  it("round-trips layout pins and ranks", () => {
    const source = "flow\n\nstep a\nstep b\n\na -> b\n\n@layout\npin a 120 -40.5\nrank same a b\n";
    expect(format(source).text).toBe(source);
    expect(parse(source).doc.layout).toEqual({ pins: { a: { x: 120, y: -40.5 } }, ranks: [["a", "b"]] });
  });

  it("escapes quotes in labels", () => {
    const source = 'flow\n\nstep a "say \\"hi\\""\n';
    expect(parse(source).doc.nodes[0]!.label).toBe('say "hi"');
    expect(format(source).text).toBe(source);
  });
});
