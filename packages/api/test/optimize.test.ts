import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { BadRequest, MAX_OPTIMIZE_RECORD_FIELDS, OPTIMIZE_LIMITS, OptimizeLimitError, optimizeFiles, optimizeRequest, readOptimizeRequest } from "../src/index.ts";
import { findPreset, optimizeLayout } from "@dg/core/portable";

vi.mock("@dg/core/portable", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dg/core/portable")>();
  return { ...actual, optimizeLayout: vi.fn(actual.optimizeLayout) };
});

const FIXTURE = new URL("../../../evals/quality-corpus/cases/usecase/dense-clinic-booking.dg", import.meta.url);

function flowWithNodes(count: number): string {
  return `flow\n${Array.from({ length: count }, (_, index) => `step n${index} "Node ${index}"`).join("\n")}\n`;
}

function flowWithRelations(count: number): string {
  const nodes = 21;
  const pairs: string[] = [];
  for (let from = 0; from < nodes && pairs.length < count; from += 1) {
    for (let to = from + 1; to < nodes && pairs.length < count; to += 1) pairs.push(`n${from} -> n${to}`);
  }
  return `flow\n${Array.from({ length: nodes }, (_, index) => `step n${index} "N${index}"`).join("\n")}\n${pairs.join("\n")}\n`;
}

function classWithFields(name: string, count: number): string {
  return `class "${name}"\nclass ${name} {\n${Array.from({ length: count }, (_, index) => `  +m${index}: int`).join("\n")}\n}\n`;
}

describe("shared optimizer request", () => {
  it("keeps the server budget fixed at the hosted values", () => {
    expect(OPTIMIZE_LIMITS).toEqual({ nodes: 100, relations: 120, sceneItems: 1500 });
    expect(MAX_OPTIMIZE_RECORD_FIELDS).toBe(500);
  });

  it("returns an actual unapplied proposal for the dense fixture and leaves the caller's files unchanged", async () => {
    const source = readFileSync(FIXTURE, "utf8");
    const files = { "dense-clinic-booking.dg": source };
    const before = structuredClone(files);
    const result = await optimizeRequest({ files, entry: "dense-clinic-booking.dg", preset: "google-docs" });
    expect(files).toEqual(before);
    expect(result).toMatchObject({ ok: true, compiled: true, applied: false, saved: false, outcome: "proposal" });
    if (!result.ok) throw new Error("expected a proposal");
    expect(result.currentSource).toMatchObject({ qualityOk: false, severeErrors: 1 });
    expect(result.proposal).toMatchObject({ available: true, direction: "down", after: { severeErrors: 0 } });
    expect(result.optimization.chosenDirection).toBe("down");
  });

  it("uses google-docs by default and rejects unknown, inherited or non-string presets", () => {
    expect(readOptimizeRequest({ files: { "a.dg": "flow" }, entry: "a.dg" }).preset.id).toBe("google-docs");
    for (const preset of ["missing", "constructor", "__proto__", 7]) {
      expect(() => readOptimizeRequest({ files: { "a.dg": "flow" }, entry: "a.dg", preset })).toThrow(BadRequest);
    }
  });

  it("rejects caller-supplied limits, unknown fields and non-object bodies before any layout", () => {
    expect(() => readOptimizeRequest({ files: { "a.dg": "flow" }, entry: "a.dg", limits: { nodes: 10_000 } })).toThrow(/unknown field limits/);
    expect(() => readOptimizeRequest({ files: { "a.dg": "flow" }, entry: "a.dg", imports: {} })).toThrow(BadRequest);
    expect(() => readOptimizeRequest(["flow"])).toThrow(BadRequest);
    expect(() => readOptimizeRequest(null)).toThrow(BadRequest);
  });

  it("enforces the server node budget with a limit error rather than a crash", async () => {
    const preset = findPreset("google-docs")!;
    await expect(optimizeFiles({ "many.dg": flowWithNodes(101) }, "many.dg", preset)).rejects.toBeInstanceOf(OptimizeLimitError);
  });

  it("enforces the server relation budget before layout", async () => {
    await expect(optimizeFiles({ "wide.dg": flowWithRelations(121) }, "wide.dg", findPreset("google-docs")!)).rejects.toMatchObject({ status: 413 });
  });

  // Node timing only: it does not measure Worker CPU or memory, which remains a pre-deployment gate.
  it("accepts a diagram exactly at the relation budget", async () => {
    const atLimit = await optimizeFiles({ "wide.dg": flowWithRelations(120) }, "wide.dg", findPreset("google-docs")!);
    expect(atLimit.ok).toBe(true);
  }, 30_000);

  it("rejects aggregate record fields before layout, including fields pulled in through imports", async () => {
    const preset = findPreset("google-docs")!;
    vi.mocked(optimizeLayout).mockClear();
    const oversized = classWithFields("Big", MAX_OPTIMIZE_RECORD_FIELDS + 1);
    await expect(optimizeFiles({ "big.dg": oversized }, "big.dg", preset)).rejects.toMatchObject({ status: 413 });
    const split = {
      "view.dg": 'class "View"\nuse ./a.dg\nuse ./b.dg\n',
      "a.dg": classWithFields("A", 250),
      "b.dg": classWithFields("B", 251),
    };
    await expect(optimizeFiles(split, "view.dg", preset)).rejects.toBeInstanceOf(OptimizeLimitError);
    expect(optimizeLayout).not.toHaveBeenCalled();
  });

  it("counts declarations pulled in through imports against the same budget", async () => {
    const preset = findPreset("google-docs")!;
    const files = {
      "view.dg": "architecture \"View\"\nuse ./big.dg\n",
      "big.dg": `model big\n${Array.from({ length: 101 }, (_, index) => `service s${index} "S${index}"`).join("\n")}\n`,
    };
    await expect(optimizeFiles(files, "view.dg", preset)).rejects.toMatchObject({ status: 413 });
  });

  it("reports compile errors as diagnostics without echoing the source", async () => {
    const secret = "NEVER-ECHO-DRAFT-SOURCE";
    const result = await optimizeRequest({ files: { "bad.dg": `flow\nsetp a\n# ${secret}` }, entry: "bad.dg", preset: "raw" });
    expect(result).toMatchObject({ ok: false, applied: false, saved: false, compiled: false });
    expect(JSON.stringify(result)).not.toContain(secret);
  });
});
