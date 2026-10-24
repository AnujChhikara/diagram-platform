import { describe, expect, it, vi } from "vitest";
import * as draw from "../src/draw.ts";
import { compile } from "../src/workspace.ts";
import { findPreset, resolvePreset } from "../src/presets.ts";
import { LayoutOptimizationLimitError, MAX_OPTIMIZER_NODES, MAX_OPTIMIZER_RELATIONS, MAX_OPTIMIZER_SCENE_ITEMS, optimizeLayout } from "../src/optimizer.ts";
import { planPresetExport } from "../src/preset-export.ts";
import { smallestTextPoints } from "../src/text-metrics.ts";
import { bundleFor, loadCatalog, REPO_ROOT } from "../../../scripts/quality-corpus.ts";

const docs = resolvePreset(findPreset("google-docs")!, "png");

async function optimizeCorpusCase(id: string) {
  const entry = loadCatalog().cases.find((item) => item.id === id);
  if (entry === undefined) throw new Error(`missing corpus case ${id}`);
  const { files, problems } = bundleFor(REPO_ROOT, entry.source);
  if (problems.length > 0) throw new Error(problems.join("; "));
  const compiled = compile(files, entry.source);
  if (!compiled.ok) throw new Error(compiled.diagnostics.map((item) => item.message).join("; "));
  const original = structuredClone({ doc: compiled.doc, used: compiled.used, sources: compiled.sources, files });
  return { compiled, files, original, result: await optimizeLayout(compiled, docs) };
}

describe("bounded shared layout optimizer", () => {
  it("reproducibly keeps the baseline on a complete tie", async () => {
    const compiled = compile({ "tie.dg": 'flow "Tie"\nstep only "Only node"\n' }, "tie.dg");
    const first = await optimizeLayout(compiled, docs);
    const second = await optimizeLayout(compiled, docs);
    expect(first.chosenDirection).toBe("down");
    expect(first.changed).toBe(false);
    expect(first).toEqual(second);
  });

  it("improves real severe Docs-width cases without mutating source or semantic input", async () => {
    for (const id of ["usecase/dense-clinic-booking", "dfd/dense-order-processing", "model/long-labels-payments"]) {
      const { compiled, files, original, result } = await optimizeCorpusCase(id);
      expect(result.before.quality.findings.some((finding) => finding.category === "font-size" && finding.severity === "error")).toBe(true);
      expect(result.chosenDirection).toBe("down");
      expect(result.after.smallestTextPoints).toBeGreaterThan(result.before.smallestTextPoints!);
      expect(result.after.severeErrors).toBeLessThanOrEqual(result.before.severeErrors);
      expect(result.after.collisionOrClippingErrors).toBeLessThanOrEqual(result.before.collisionOrClippingErrors);
      for (const candidate of result.candidates.filter((item) => item.eligible && item.placement)) {
        expect(candidate.placement!.severeErrors).toBeLessThanOrEqual(result.before.severeErrors);
        expect(candidate.placement!.collisionOrClippingErrors).toBeLessThanOrEqual(result.before.collisionOrClippingErrors);
      }
      expect(compiled.doc.view?.direction).toBeUndefined();
      expect(compiled.sources[compiled.entry]).toBeDefined();
      expect({ doc: compiled.doc, used: compiled.used, sources: compiled.sources }).toEqual({ doc: original.doc, used: original.used, sources: original.sources });
      expect(files).toEqual(original.files);
      expect(result.candidates.map((candidate) => candidate.direction)).toEqual(["right", "down"]);
      expect(result.candidates.every((candidate) => candidate.status === "evaluated" && candidate.eligible)).toBe(true);
    }
  });

  it("uses fixed height to change the selected optimization", async () => {
    const entry = loadCatalog().cases.find((item) => item.id === "usecase/dense-clinic-booking")!;
    const { files } = bundleFor(REPO_ROOT, entry.source);
    const compiled = compile(files, entry.source);
    const unconstrained = await optimizeLayout(compiled, docs);
    const fixedHeight = await optimizeLayout(compiled, { ...docs, targetHeight: 250 });

    expect(unconstrained.chosenDirection).toBe("down");
    expect(fixedHeight.chosenDirection).toBe("right");
    expect(fixedHeight.before.content.height).toBe(250);
    expect(fixedHeight.after.content.height).toBe(250);
  });

  it("keeps imported entities and constraints untouched and suppresses unsafe turns", async () => {
    const files = {
      "view.dg": 'architecture "Imported"\nuse ./system.dg\n',
      "system.dg": 'model shop\nservice api "API"\nstore db "Database"\napi -> db\n\n@layout\npin api 100 80\nrank same api db\n',
    };
    const compiled = compile(files, "view.dg");
    expect(compiled.ok).toBe(true);
    const beforeNodes = structuredClone(compiled.used.nodes);
    const beforeEdges = structuredClone(compiled.used.edges);
    const beforeSources = structuredClone(compiled.sources);
    const result = await optimizeLayout(compiled, docs);
    expect(result.chosenDirection).toBe("right");
    expect(result.candidates).toHaveLength(1);
    expect(result.recommendations.join(" ")).toMatch(/pins or ranks/);
    expect(compiled.used.nodes).toEqual(beforeNodes);
    expect(compiled.used.edges).toEqual(beforeEdges);
    expect(compiled.sources).toEqual(beforeSources);
    expect(compiled.doc.view?.direction).toBeUndefined();
  });

  it("rejects a failed compilation before attempting layout", async () => {
    const compiled = compile({ "broken.dg": 'flow "Broken"\nuse ./missing.dg\n' }, "broken.dg");
    expect(compiled.ok).toBe(false);
    const spy = vi.spyOn(draw, "layout");
    try {
      await expect(optimizeLayout(compiled, docs)).rejects.toThrow(/cannot optimize a compiled diagram with errors/);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("leaves specialized layouts unchanged and recommends a split or larger placement", async () => {
    const compiled = compile({ "chart.dg": 'orgchart "Team"\nmember lead "Engineering lead"\n' }, "chart.dg");
    expect(compiled.ok).toBe(true);
    const result = await optimizeLayout(compiled, docs);
    expect(result.chosenDirection).toBeNull();
    expect(result.changed).toBe(false);
    expect(result.candidates).toHaveLength(1);
    expect(result.recommendations.join(" ")).toMatch(/specialized orgchart layout/);
    expect(result.recommendations.join(" ")).toMatch(/split the diagram/);
  });

  it("uses the exact fixed print content box and rejects invalid dimensions", async () => {
    const compiled = compile({ "simple.dg": 'flow "Simple"\nstep only "Only"\n' }, "simple.dg");
    const print = resolvePreset(findPreset("a4-portrait")!, "pdf");
    const result = await optimizeLayout(compiled, print);
    expect(result.before.content).toEqual({ width: 650, height: 979 });
    expect(result.after.content).toEqual({ width: 650, height: 979 });
    await expect(optimizeLayout(compiled, {
      ...docs,
      margins: { top: 0, right: 72, bottom: 0, left: 72 },
      targetWidth: 144,
    })).rejects.toThrow(/usable content/);
    await expect(optimizeLayout(compiled, { ...docs, targetHeight: Number.NaN })).rejects.toThrow(/target height/);
  });

  it("matches exporter placement when resolved target dimensions are removed", async () => {
    const compiled = compile({ "natural.dg": 'flow "Natural"\nstep first "First"\nstep second "Second"\nfirst -> second\n' }, "natural.dg");
    const scene = await draw.layout(compiled);
    const unresolved = { ...docs };
    delete unresolved.targetWidth;
    delete unresolved.targetHeight;
    const plan = planPresetExport(scene, unresolved);
    const result = await optimizeLayout(compiled, unresolved);

    expect(plan.contentWidth).toBe(scene.width);
    expect(plan.contentHeight).toBe(scene.height);
    expect(plan.contentScale).toBe(1);
    expect(result.before.content).toEqual({ width: plan.contentWidth });
    expect(result.before.smallestTextPoints).toBe(smallestTextPoints(scene, {
      width: plan.contentWidth,
      height: plan.contentHeight,
    }));
    expect(result.before.content.width).not.toBe(docs.targetWidth);
  });

  it.each([
    ["a4-portrait", "a4", 650],
    ["letter-portrait", "letter", 672],
  ] as const)("keeps %s findings and target aligned with unbounded exporter height", async (presetId, target, width) => {
    const steps = Array.from({ length: 15 }, (_, index) => `step n${index} "Node ${index}"`);
    const edges = Array.from({ length: 14 }, (_, index) => `n${index} -> n${index + 1}`);
    const compiled = compile({ "chain.dg": ['flow "Chain"', "direction down", ...steps, ...edges, ""].join("\n") }, "chain.dg");
    expect(compiled.ok).toBe(true);
    const settings = resolvePreset(findPreset(presetId)!, "svg");
    delete settings.targetHeight;

    const scene = await draw.layout(compiled);
    const plan = planPresetExport(scene, settings);
    const result = await optimizeLayout(compiled, settings);
    const exactBox = { width: plan.contentWidth, height: plan.contentHeight };

    expect(plan.contentScale).toBe(1);
    expect(plan.contentHeight).toBe(scene.height);
    expect(result.before.content).toEqual({ width });
    expect(result.before.smallestTextPoints).toBe(smallestTextPoints(scene, exactBox));
    expect(result.before.smallestTextPoints).toBeGreaterThanOrEqual(7);
    expect(result.before.quality.target).toEqual({ name: target, width });
    expect(result.before.quality.target).not.toHaveProperty("height");
    expect(result.before.quality.findings.filter((finding) => finding.category === "font-size")).toEqual([]);
    expect(result.before.quality.findings.filter((finding) => finding.category === "page-fitting" && finding.severity !== "info")).toEqual([]);
    expect(result.chosenDirection).toBe("down");
  });

  it("still reports shrink for a genuine fixed print height", async () => {
    const steps = Array.from({ length: 15 }, (_, index) => `step n${index} "Node ${index}"`);
    const edges = Array.from({ length: 14 }, (_, index) => `n${index} -> n${index + 1}`);
    const compiled = compile({ "chain.dg": ['flow "Chain"', "direction down", ...steps, ...edges, ""].join("\n") }, "chain.dg");
    const settings = resolvePreset(findPreset("a4-portrait")!, "svg");
    const scene = await draw.layout(compiled);
    const plan = planPresetExport(scene, settings);
    const result = await optimizeLayout(compiled, settings);

    expect(plan.contentScale).toBeLessThan(1);
    expect(result.before.content).toEqual({ width: 650, height: 979 });
    expect(result.before.quality.target).toEqual({ name: "a4", width: 650, height: 979 });
    expect(result.before.smallestTextPoints).toBe(smallestTextPoints(scene, { width: 650, height: 979 }));
    expect(result.before.smallestTextPoints).toBeLessThan(7);
    expect(result.before.quality.findings.some((finding) => finding.category === "page-fitting")).toBe(true);
    expect(result.before.quality.findings.some((finding) => finding.category === "font-size" && finding.message.includes("target 650×979px"))).toBe(true);
    expect(result.chosenDirection).toBe("down");
  });

  it("rejects invalid destination settings", async () => {
    const compiled = compile({ "simple.dg": 'flow "Simple"\nstep only "Only"\n' }, "simple.dg");
    await expect(optimizeLayout(compiled, {
      ...docs,
      preset: { ...docs.preset, margins: { top: -1, right: 0, bottom: 0, left: 0 } },
    })).rejects.toThrow(/preset margins/);
    await expect(optimizeLayout(compiled, { ...docs, scale: Number.NaN })).rejects.toThrow(/export scale/);
    await expect(optimizeLayout(compiled, { ...docs, format: "pdf" })).rejects.toThrow(/not supported/);
  });

  it("rejects diagrams above the declared-node bound", async () => {
    const nodes = Array.from({ length: MAX_OPTIMIZER_NODES + 1 }, (_, index) => `step n${index} "Node ${index}"`).join("\n");
    const compiled = compile({ "large.dg": `flow "Large"\n${nodes}\n` }, "large.dg");
    expect(compiled.ok).toBe(true);
    await expect(optimizeLayout(compiled, docs)).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "node-limit" });
  });

  it("includes nodes from reachable imported models in the declared-node bound", async () => {
    const nodes = Array.from({ length: MAX_OPTIMIZER_NODES + 1 }, (_, index) => `service n${index} "Node ${index}"`).join("\n");
    const compiled = compile({
      "entry.dg": 'architecture "Imported size"\nuse ./model.dg\n',
      "model.dg": `model imported\n${nodes}\n`,
    }, "entry.dg");
    expect(compiled.ok).toBe(true);
    expect(compiled.used.nodes).toHaveLength(MAX_OPTIMIZER_NODES + 1);
    await expect(optimizeLayout(compiled, docs)).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "node-limit" });
  });

  it("accepts entry relations exactly at the bound without running real layout", async () => {
    const nodes = Array.from({ length: 10 }, (_, index) => `step n${index} "Node ${index}"`).join("\n");
    const edges = Array.from({ length: MAX_OPTIMIZER_RELATIONS }, () => "n0 -> n1").join("\n");
    const compiled = compile({ "edges.dg": `flow "Edges"\n${nodes}\n${edges}\n` }, "edges.dg");
    expect(compiled.ok).toBe(true);
    expect(compiled.doc.edges).toHaveLength(MAX_OPTIMIZER_RELATIONS);
    const spy = vi.spyOn(draw, "layout").mockResolvedValue({ width: 100, height: 100, items: [] } as never);
    try {
      await expect(optimizeLayout(compiled, docs)).resolves.toMatchObject({ chosenDirection: "down" });
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("rejects entry relations above the bound before any layout call", async () => {
    const nodes = Array.from({ length: 10 }, (_, index) => `step n${index} "Node ${index}"`).join("\n");
    const edges = Array.from({ length: MAX_OPTIMIZER_RELATIONS + 1 }, () => "n0 -> n1").join("\n");
    const compiled = compile({ "edges.dg": `flow "Edges"\n${nodes}\n${edges}\n` }, "edges.dg");
    expect(compiled.ok).toBe(true);
    const spy = vi.spyOn(draw, "layout");
    try {
      await expect(optimizeLayout(compiled, docs)).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "relation-limit" });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("counts edges from imported models toward the relation bound before any layout call", async () => {
    const nodes = Array.from({ length: 10 }, (_, index) => `service n${index} "Node ${index}"`).join("\n");
    const entryEdges = Array.from({ length: 250 }, () => "n0 -> n1").join("\n");
    const importedEdges = Array.from({ length: 251 }, () => "n0 -> n1").join("\n");
    const compiled = compile({
      "entry.dg": `architecture "Imported relations"\nuse ./model.dg\n${entryEdges}\n`,
      "model.dg": `model imported\n${nodes}\n${importedEdges}\n`,
    }, "entry.dg");
    expect(compiled.ok).toBe(true);
    expect(compiled.used.edges).toHaveLength(251);
    const spy = vi.spyOn(draw, "layout");
    try {
      await expect(optimizeLayout(compiled, docs)).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "relation-limit" });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("counts nested sequence messages toward the relation bound before any layout call", async () => {
    const messages = Array.from({ length: MAX_OPTIMIZER_RELATIONS }, (_, index) => `api -> db: m${index}`).join("\n");
    const compiled = compile({ "seq.dg": `sequence\n${messages}\nalt ok\napi -> db: nested\nend\n` }, "seq.dg");
    expect(compiled.ok).toBe(true);
    const spy = vi.spyOn(draw, "layout");
    try {
      await expect(optimizeLayout(compiled, docs)).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "relation-limit" });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps every catalog fixture below the relation bound", async () => {
    const spy = vi.spyOn(draw, "layout").mockRejectedValue(new Error("reached layout"));
    try {
      for (const entry of loadCatalog().cases) {
        const { files, problems } = bundleFor(REPO_ROOT, entry.source);
        if (problems.length > 0) continue;
        const compiled = compile(files, entry.source);
        if (!compiled.ok) continue;
        const outcome = await optimizeLayout(compiled, docs).then(() => "ok", (error: unknown) => error);
        expect(outcome, entry.id).toBeInstanceOf(Error);
        expect((outcome as Error).message, entry.id).not.toMatch(/explicit relations/);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("rejects a baseline scene above the scene-item bound", async () => {
    const compiled = compile({ "many.dg": 'flow "Many"\nstep only "Only"\n' }, "many.dg");
    const spy = vi.spyOn(draw, "layout").mockResolvedValue({
      width: 100,
      height: 100,
      items: Array.from({ length: 5_001 }, () => ({})),
    } as never);
    try {
      await expect(optimizeLayout(compiled, docs)).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "scene-item-limit" });
    } finally {
      spy.mockRestore();
    }
  });
});

describe("caller-selected optimizer limits", () => {
  const chain = (nodes: number) => Array.from({ length: nodes }, (_, index) => `step n${index} "Node ${index}"`).join("\n");

  it("rejects a tighter declared-node limit before any layout call", async () => {
    const compiled = compile({ "three.dg": `flow "Three"\n${chain(3)}\n` }, "three.dg");
    expect(compiled.ok).toBe(true);
    const spy = vi.spyOn(draw, "layout");
    try {
      const outcome = optimizeLayout(compiled, docs, { limits: { nodes: 2 } });
      await expect(outcome).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "node-limit", limit: 2 });
      await expect(outcome).rejects.toThrow(/limited to 2 declared nodes/);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("counts entry and imported edges and nested sequence messages against a tighter relation limit", async () => {
    const edges = Array.from({ length: 3 }, () => "n0 -> n1").join("\n");
    const flowCompiled = compile({ "edges.dg": `flow "Edges"\n${chain(2)}\n${edges}\n` }, "edges.dg");
    const importedCompiled = compile({
      "entry.dg": 'architecture "Imported"\nuse ./model.dg\nn0 -> n1\n',
      "model.dg": `model imported\nservice n0 "A"\nservice n1 "B"\nn0 -> n1\nn0 -> n1\n`,
    }, "entry.dg");
    const sequenceCompiled = compile({ "seq.dg": "sequence\napi -> db: a\napi -> db: b\nalt ok\napi -> db: nested\nend\n" }, "seq.dg");
    expect(flowCompiled.ok && importedCompiled.ok && sequenceCompiled.ok).toBe(true);
    expect(importedCompiled.used.edges).toHaveLength(2);
    const spy = vi.spyOn(draw, "layout");
    try {
      await expect(optimizeLayout(flowCompiled, docs, { limits: { relations: 2 } })).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "relation-limit", limit: 2 });
      await expect(optimizeLayout(importedCompiled, docs, { limits: { relations: 2 } })).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "relation-limit", limit: 2 });
      await expect(optimizeLayout(sequenceCompiled, docs, { limits: { relations: 2 } })).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "relation-limit", limit: 2 });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("accepts a diagram exactly at a tighter limit", async () => {
    const compiled = compile({ "two.dg": `flow "Two"\n${chain(2)}\nn0 -> n1\n` }, "two.dg");
    const spy = vi.spyOn(draw, "layout").mockResolvedValue({ width: 100, height: 100, items: [] } as never);
    try {
      await expect(optimizeLayout(compiled, docs, { limits: { nodes: 2, relations: 1 } })).resolves.toMatchObject({ chosenDirection: "down" });
    } finally {
      spy.mockRestore();
    }
  });

  it("cannot raise a hard bound or accept invalid limit values", async () => {
    const compiled = compile({ "simple.dg": 'flow "Simple"\nstep only "Only"\n' }, "simple.dg");
    const spy = vi.spyOn(draw, "layout");
    try {
      const invalid: unknown[] = [
        { nodes: MAX_OPTIMIZER_NODES + 1 },
        { relations: MAX_OPTIMIZER_RELATIONS + 1 },
        { sceneItems: MAX_OPTIMIZER_SCENE_ITEMS + 1 },
        { nodes: 0 },
        { relations: -1 },
        { sceneItems: 1.5 },
        { nodes: Number.NaN },
        { nodes: Number.POSITIVE_INFINITY },
        { nodes: "10" },
        { nodes: null },
        { toString: 10 },
      ];
      for (const limits of invalid) {
        await expect(optimizeLayout(compiled, docs, { limits: limits as never })).rejects.toThrow(/integer from 1 to|unknown optimizer limit/);
      }
      await expect(optimizeLayout(compiled, docs, { limits: { nodes: 10, maxNodes: 10 } as never })).rejects.toThrow(/unknown optimizer limit "maxNodes"/);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("rejects null and non-object options, limits and unknown option keys before layout", async () => {
    const compiled = compile({ "simple.dg": 'flow "Simple"\nstep only "Only"\n' }, "simple.dg");
    const spy = vi.spyOn(draw, "layout");
    try {
      await expect(optimizeLayout(compiled, docs, null as never)).rejects.toThrow(/optimizer options must be an object/);
      await expect(optimizeLayout(compiled, docs, "limits" as never)).rejects.toThrow(/optimizer options must be an object/);
      await expect(optimizeLayout(compiled, docs, [] as never)).rejects.toThrow(/optimizer options must be an object/);
      await expect(optimizeLayout(compiled, docs, { limits: null } as never)).rejects.toThrow(/limits must be an object/);
      await expect(optimizeLayout(compiled, docs, { limits: [] } as never)).rejects.toThrow(/limits must be an object/);
      await expect(optimizeLayout(compiled, docs, { limits: "nodes" } as never)).rejects.toThrow(/limits must be an object/);
      await expect(optimizeLayout(compiled, docs, { limit: { nodes: 2 } } as never)).rejects.toThrow(/unknown optimizer option "limit"/);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("treats undefined options and limits as the default", async () => {
    const compiled = compile({ "simple.dg": 'flow "Simple"\nstep only "Only"\n' }, "simple.dg");
    const defaults = await optimizeLayout(compiled, docs);
    await expect(optimizeLayout(compiled, docs, undefined)).resolves.toEqual(defaults);
    await expect(optimizeLayout(compiled, docs, { limits: undefined })).resolves.toEqual(defaults);
    await expect(optimizeLayout(compiled, docs, { limits: { nodes: undefined } })).resolves.toEqual(defaults);
  });

  it("keeps defaults unchanged when limits are omitted or set to the hard bounds", async () => {
    const compiled = compile({ "simple.dg": 'flow "Simple"\nstep only "Only"\n' }, "simple.dg");
    const defaults = await optimizeLayout(compiled, docs);
    await expect(optimizeLayout(compiled, docs, {})).resolves.toEqual(defaults);
    await expect(optimizeLayout(compiled, docs, { limits: {} })).resolves.toEqual(defaults);
    await expect(optimizeLayout(compiled, docs, {
      limits: { nodes: MAX_OPTIMIZER_NODES, relations: MAX_OPTIMIZER_RELATIONS, sceneItems: MAX_OPTIMIZER_SCENE_ITEMS },
    })).resolves.toEqual(defaults);
  });

  it("honours a tighter scene-item limit on the baseline and on the alternate direction", async () => {
    const compiled = compile({ "many.dg": 'flow "Many"\nstep only "Only"\n' }, "many.dg");
    const baselineSpy = vi.spyOn(draw, "layout").mockResolvedValue({
      width: 100,
      height: 100,
      items: Array.from({ length: 101 }, () => ({})),
    } as never);
    try {
      await expect(optimizeLayout(compiled, docs, { limits: { sceneItems: 100 } })).rejects.toMatchObject<Partial<LayoutOptimizationLimitError>>({ code: "scene-item-limit", limit: 100 });
    } finally {
      baselineSpy.mockRestore();
    }

    const candidateSpy = vi.spyOn(draw, "layout")
      .mockResolvedValueOnce({ width: 100, height: 100, items: [] } as never)
      .mockResolvedValueOnce({ width: 100, height: 100, items: Array.from({ length: 101 }, () => ({})) } as never);
    try {
      const result = await optimizeLayout(compiled, docs, { limits: { sceneItems: 100 } });
      expect(result.candidates[1]).toMatchObject({ direction: "right", status: "skipped", eligible: false });
      expect(result.candidates[1]!.reason).toMatch(/100-item scene bound/);
      expect(result.chosenDirection).toBe("down");
    } finally {
      candidateSpy.mockRestore();
    }
  });
});
