import { describe, expect, it } from "vitest";
import { KINDS } from "@dg/model";
import { format, parse } from "../src/index.ts";

function withComments(source: string): { text: string; count: number } {
  let count = 0;
  const lines = source.split("\n").flatMap((line, index) => {
    if (index === 0 || line.trim() === "") return [line];
    const indent = line.match(/^\s*/)?.[0] ?? "";
    count++;
    return [`${indent}# note ${count}`, line];
  });
  return { text: ["# top of file", ...lines, "# the end"].join("\n"), count: count + 2 };
}

describe("comments", () => {
  it.each(Object.values(KINDS))("keeps every comment in the $name example through fmt", (spec) => {
    const { text, count } = withComments(spec.example);
    const formatted = format(text).text!;
    expect(formatted.split("\n").filter((line) => line.trim().startsWith("#"))).toHaveLength(count);
    expect(format(formatted).text).toBe(formatted);
  });

  it("puts a comment above the statement it described, indented to match", () => {
    const source = 'flow\n# entry\nstart a "A"\ngroup g {\n  # inside\n  step b\n  # before the brace\n}\n# arrow\na -> b\n';
    expect(format(source).text).toBe('flow\n\n# entry\nstart a "A"\ngroup g {\n  # inside\n  step b\n}\n\n# before the brace\n# arrow\na -> b\n');
  });

  it("keeps comments on table columns and sequence blocks", () => {
    const er = format("er\ntable t {\n  # primary key\n  id uuid pk\n}\n").text!;
    expect(er).toContain("table t {\n  # primary key\n  id uuid pk\n}");
    const sequence = format("sequence\n# only when cached\nalt hit\n  # fast path\n  a -> b: x\nend\n").text!;
    expect(sequence).toContain("# only when cached\nalt hit\n  # fast path\n  a -> b: x\nend");
  });

  it("keeps comments in the model so edits carry them", () => {
    const { doc } = parse("flow\n# why\na -> b\n");
    expect(doc.edges[0]!.comments).toEqual(["# why"]);
  });
});
