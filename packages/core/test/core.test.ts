import { describe, expect, it } from "vitest";
import { compile, docsScale, layout, layoutNotes, listIcons, normalisePath, qualityReport, readability, toSvg } from "../src/index.ts";

const MODEL = "model m\nservice api \"API\"\nstore db \"DB\"\napi -> db \"SQL\"\n";

describe("workspace", () => {
  it("normalises paths relative to the using file", () => {
    expect(normalisePath("./system.dg")).toBe("system.dg");
    expect(normalisePath("../shared/system.dg", "flows/a.dg")).toBe("shared/system.dg");
    expect(normalisePath("system.dg", "flows/a.dg")).toBe("flows/system.dg");
  });

  it("resolves use and collects the used nodes and edges", () => {
    const compiled = compile({ "m.dg": MODEL, "s.dg": "sequence\nuse ./m.dg\napi -> db: read" }, "s.dg");
    expect(compiled.ok).toBe(true);
    expect(compiled.used.nodes.map((node) => node.id)).toEqual(["api", "db"]);
    expect(compiled.used.edges).toHaveLength(1);
  });

  it("resolves use through another model", () => {
    const files = {
      "base.dg": MODEL,
      "more.dg": "model more\nuse ./base.dg\nqueue q \"Queue\"\napi ->> q",
      "s.dg": "sequence\nuse ./more.dg\napi -> q: publish\napi -> db: write",
    };
    const compiled = compile(files, "s.dg");
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.used.nodes.map((node) => node.id).sort()).toEqual(["api", "db", "q"]);
  });

  it("reports a missing used file", () => {
    const compiled = compile({ "s.dg": "sequence\nuse ./nope.dg\na -> b" }, "s.dg");
    expect(compiled.ok).toBe(false);
    expect(compiled.diagnostics[0]!.code).toBe("E113");
  });

  it("does not loop on files that use each other", () => {
    const files = { "a.dg": "model a\nuse ./b.dg\nservice x", "b.dg": "model b\nuse ./a.dg\nservice y" };
    expect(() => compile(files, "a.dg")).not.toThrow();
  });

  it("renders every kind through one entry point", async () => {
    const files = { "m.dg": MODEL, "arch.dg": "architecture \"A\"\nuse ./m.dg", "s.dg": "sequence\nuse ./m.dg\napi -> db: read" };
    for (const entry of ["m.dg", "arch.dg", "s.dg"]) {
      const svg = toSvg(await layout(compile(files, entry)));
      expect(svg).toContain("<svg");
      expect(svg).toContain(">DB</tspan>");
    }
  });
});

describe("docs sizing", () => {
  it("fills the page width at three times the pixel density", () => {
    expect(docsScale(1248, 400) * 1248).toBeCloseTo(1872);
  });

  it("renders narrow diagrams at three times their size", () => {
    expect(docsScale(300, 200)).toBe(3);
  });

  it("stays under the Google Docs pixel limit", () => {
    const scale = docsScale(700, 12000);
    expect(700 * scale * 12000 * scale).toBeLessThanOrEqual(25_000_000 + 1);
  });
});

describe("layout notes", () => {
  it("warns about diagrams too wide for a page and stays quiet for small ones", async () => {
    const chain = Array.from({ length: 12 }, (_, index) => `step s${index} "Step number ${index}"`).join("\n");
    const links = Array.from({ length: 11 }, (_, index) => `s${index} -> s${index + 1}`).join("\n");
    const wide = await layout(compile({ "w.dg": `flow\ndirection right\n${chain}\n${links}\n` }, "w.dg"));
    expect(layoutNotes(wide).join(" ")).toMatch(/Google Docs page width/);
    const small = await layout(compile({ "s.dg": "flow\na -> b\n" }, "s.dg"));
    expect(layoutNotes(small)).toEqual([]);
  });

  it("wide scene with direction right suggests 'use direction down'", async () => {
    const chain = Array.from({ length: 12 }, (_, index) => `step s${index} "Step number ${index}"`).join("\n");
    const links = Array.from({ length: 11 }, (_, index) => `s${index} -> s${index + 1}`).join("\n");
    const wide = await layout(compile({ "w.dg": `flow\ndirection right\n${chain}\n${links}\n` }, "w.dg"));
    const note = layoutNotes(wide, true, undefined, "right").join(" ");
    expect(note).toMatch(/use direction down/);
    expect(note).not.toMatch(/use direction right/);
  });

  it("wide scene with direction down does NOT suggest 'use direction down'", async () => {
    const chain = Array.from({ length: 12 }, (_, index) => `step s${index} "Step number ${index}"`).join("\n");
    const links = Array.from({ length: 11 }, (_, index) => `s${index} -> s${index + 1}`).join("\n");
    const wide = await layout(compile({ "w.dg": `flow\ndirection right\n${chain}\n${links}\n` }, "w.dg"));
    // even though the scene is wide, if direction is already "down" we should not say "use direction down"
    const note = layoutNotes(wide, true, undefined, "down").join(" ");
    expect(note).not.toMatch(/use direction down/);
    expect(note).toMatch(/too wide even top to bottom/);
  });

  it("tall scene with direction down suggests 'use direction right'", async () => {
    // A long chain laid out direction down produces a tall scene
    const chain = Array.from({ length: 12 }, (_, index) => `step s${index} "Step number ${index}"`).join("\n");
    const links = Array.from({ length: 11 }, (_, index) => `s${index} -> s${index + 1}`).join("\n");
    const tallScene = await layout(compile({ "t.dg": `flow\ndirection down\n${chain}\n${links}\n` }, "t.dg"));
    // Verify the scene is actually taller than wide; if not, the test is a no-op
    expect(tallScene.height).toBeGreaterThan(tallScene.width);
    const note = layoutNotes(tallScene, true, undefined, "down").join(" ");
    expect(note).toMatch(/use direction right/);
    expect(note).not.toMatch(/use direction down/);
  });
});

describe("readability checks", () => {
  it("finds a node trapped in a group frame and lets the layout push it out", async () => {
    const scene = await layout(compile({ "m.dg": 'model\ndirection down\nperson admin "Admin"\ngroup g "G" {\n  service api "API"\n  store cache "Cache"\n}\nadmin -> api\napi -> cache\n\n@layout\npin cache 400 0\n' }, "m.dg"));
    expect(readability(scene).strangersInGroups).toBe(0);
  });

  it("searches icons by all words, then by any word", () => {
    expect(listIcons("aws queue").map((icon) => icon.name)).toEqual(["aws-sqs"]);
    expect(listIcons("cloudfront sqs").map((icon) => icon.name).sort()).toEqual(["aws-cloudfront", "aws-sqs"]);
  });
});

describe("wide layered diagram aspect ratio bounds", () => {
  it("bounds wide rank layout (Case A) aspect ratio to <= 4:1 and width to <= 8192 px", async () => {
    let srcA = `architecture "Tree"\ndirection down\n`;
    for (let i = 1; i <= 99; i++) {
      srcA += `s${Math.floor((i - 1) / 3)} -> s${i}\n`;
    }
    const compiled = compile({ "a.dg": srcA }, "a.dg");
    expect(compiled.ok).toBe(true);
    const scene = await layout(compiled);
    expect(scene.width).toBeLessThanOrEqual(8192);
    expect(scene.width / scene.height).toBeLessThanOrEqual(4);
  }, 30_000);

  it("bounds long chains layout (Case B) aspect ratio to <= 2.5:1 with crossings <= 15", async () => {
    let srcB = `architecture "Chains"\n`;
    for (let i = 1; i <= 39; i++) {
      srcB += `s${Math.floor((i - 1) / 2)} -> s${i}\n`;
      if (i % 3 === 0) {
        srcB += `s${i} -> s${(i * 7) % 40}\n`;
      }
    }
    const compiled = compile({ "b.dg": srcB }, "b.dg");
    expect(compiled.ok).toBe(true);
    const scene = await layout(compiled);
    expect(scene.width / scene.height).toBeLessThanOrEqual(2.5);
    const report = qualityReport(scene);
    const crossings = report.findings.filter((f) => f.category === "crossing").length;
    expect(crossings).toBeLessThanOrEqual(15);
  }, 30_000);
});

