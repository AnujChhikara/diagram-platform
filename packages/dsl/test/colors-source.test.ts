import { describe, expect, it } from "vitest";
import { clearColors, readColors, setColors } from "../src/index.ts";

const FLOW = 'flow "Deploy"\n\nstart s "Start"\nend e "End"\ns -> e\n';

const WITH_BLOCK = `flow "Deploy"

colors {
  nodeFill "#eef2ff"
  tone1 "#4c5bd4"
}

start s "Start"
end e "End"
s -> e
`;

describe("reading and writing the colors block", () => {
  it("reads the slots in order", () => {
    expect(readColors(WITH_BLOCK)).toEqual([
      { slot: "nodeFill", value: '"#eef2ff"' },
      { slot: "tone1", value: '"#4c5bd4"' },
    ]);
  });

  it("reads nothing when the file has no block", () => {
    expect(readColors(FLOW)).toEqual([]);
  });

  it("adds a block after the header", () => {
    const source = setColors(FLOW, new Map([["nodeStroke", '"#0284c7"']]));
    expect(source).toBe(`flow "Deploy"

colors {
  nodeStroke "#0284c7"
}

start s "Start"
end e "End"
s -> e
`);
  });

  it("changes a slot in place and keeps the rest", () => {
    const source = setColors(WITH_BLOCK, new Map([["nodeFill", '"#e0f2fe"']]));
    expect(source).toContain('  nodeFill "#e0f2fe"');
    expect(source).toContain('  tone1 "#4c5bd4"');
  });

  it("adds a slot to an existing block", () => {
    const source = setColors(WITH_BLOCK, new Map([["line", '"#334155"']]));
    expect(readColors(source).map((entry) => entry.slot)).toEqual(["nodeFill", "tone1", "line"]);
  });

  it("removes a slot and drops the block when it empties", () => {
    const source = setColors(WITH_BLOCK, new Map([["nodeFill", undefined]]));
    expect(readColors(source)).toEqual([{ slot: "tone1", value: '"#4c5bd4"' }]);
    const empty = setColors(source, new Map([["tone1", undefined]]));
    expect(readColors(empty)).toEqual([]);
    expect(empty).toBe(FLOW);
  });

  it("clears the whole block", () => {
    expect(clearColors(WITH_BLOCK)).toBe(FLOW);
    expect(clearColors(FLOW)).toBe(FLOW);
  });
});
