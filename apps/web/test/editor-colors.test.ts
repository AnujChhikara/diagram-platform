import { describe, expect, it } from "vitest";
import { COLOR_SLOTS, applyColors, colorsOf } from "../src/features/editor/colors.ts";

const FLOW = 'flow "Deploy"\n\nstart s "Start"\nend e "End"\ns -> e\n';

describe("the palette the editor offers", () => {
  it("covers the palette slots an author reaches for", () => {
    const slots = COLOR_SLOTS.map((slot) => slot.slot);
    expect(slots).toContain("background");
    expect(slots).toContain("nodeFill");
    expect(slots).toContain("line");
    expect(slots).toContain("tone1");
    expect(slots).toContain("tone6");
    for (const slot of COLOR_SLOTS) expect(slot.fallback).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("reads the colours a file sets", () => {
    const source = `${FLOW}colors {
  nodeFill "#e0f2fe"
  tone1 "#7c3aed"
}
`;
    const colors = colorsOf(source);
    expect(colors.get("nodeFill")).toBe("#e0f2fe");
    expect(colors.get("tone1")).toBe("#7c3aed");
    expect(colors.has("line")).toBe(false);
  });

  it("reports the strong colour of a tone with both colours", () => {
    const source = `${FLOW}colors {
  tone2 "#f9e6ec" "#c2416b"
}
`;
    expect(colorsOf(source).get("tone2")).toBe("#c2416b");
  });

  it("writes the chosen colours into the file", () => {
    const source = applyColors(FLOW, new Map([["nodeStroke", "#0284c7"]]));
    expect(source).toContain("colors {");
    expect(source).toContain('  nodeStroke "#0284c7"');
  });

  it("keeps an explicit soft colour when the strong one changes", () => {
    const source = `${FLOW}colors {
  tone2 "#f9e6ec" "#c2416b"
}
`;
    const next = applyColors(source, new Map([["tone2", "#e11d48"]]));
    expect(next).toContain('  tone2 "#f9e6ec" "#e11d48"');
  });

  it("removes a colour that is cleared", () => {
    const source = `${FLOW}colors {
  nodeFill "#e0f2fe"
}
`;
    const next = applyColors(source, new Map([["nodeFill", undefined]]));
    expect(next).not.toContain("colors {");
    expect(next).toContain('start s "Start"');
  });
});
