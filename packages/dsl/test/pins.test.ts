import { describe, expect, it } from "vitest";
import { clearPins, parse, readPins, setPins } from "../src/index.ts";

const BASE = 'flow\n# keep this comment\na -> b\n';

describe("pins in the text", () => {
  it("adds a layout section at the end without touching the rest", () => {
    const next = setPins(BASE, new Map([["a", { x: 10.4, y: -20 }]]));
    expect(next).toBe('flow\n# keep this comment\na -> b\n\n@layout\npin a 10 -20\n');
    expect(parse(next).doc.layout?.pins).toEqual({ a: { x: 10, y: -20 } });
  });

  it("replaces an existing pin in place and appends new ones", () => {
    const source = "flow\na -> b\n\n@layout\n  pin a 1 2\nrank same a b\n";
    expect(setPins(source, new Map([["a", { x: 5, y: 6 }], ["b", { x: 7, y: 8 }]]))).toBe("flow\na -> b\n\n@layout\n  pin a 5 6\nrank same a b\npin b 7 8\n");
    expect(readPins(source)).toEqual(new Map([["a", { x: 1, y: 2 }]]));
  });

  it("removes pins and drops an empty layout section", () => {
    const source = setPins(BASE, new Map([["a", { x: 1, y: 2 }], ["b", { x: 3, y: 4 }]]));
    expect(setPins(source, new Map([["a", undefined]]))).toBe('flow\n# keep this comment\na -> b\n\n@layout\npin b 3 4\n');
    expect(clearPins(source)).toBe(BASE);
    expect(clearPins("flow\na -> b\n\n@layout\npin a 1 2\nrank same a b\n")).toBe("flow\na -> b\n\n@layout\nrank same a b\n");
  });

  it("ignores pin-like lines before the layout section", () => {
    expect(readPins("flow\npin a 1 2\n").size).toBe(0);
  });
});
