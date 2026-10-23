import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { DIAGRAM_KINDS } from "@dg/model";
import { formatReport, gradeFolder, loadPrompts } from "./eval-agents.ts";

const PERFECT = fileURLToPath(new URL("../evals/fixtures/perfect", import.meta.url));
const PERFECT_IDS = ["architecture-view-of-model", "flow-fix-broken", "sankey-budget", "sequence-login"];

describe("eval prompts", () => {
  const prompts = loadPrompts();

  it("has unique prompts covering every kind at least twice", () => {
    expect(prompts.length).toBeGreaterThanOrEqual(DIAGRAM_KINDS.length * 2);
    expect(new Set(prompts.map((prompt) => prompt.id)).size).toBe(prompts.length);
    for (const kind of DIAGRAM_KINDS) expect(prompts.filter((prompt) => prompt.expectedKind === kind).length).toBeGreaterThanOrEqual(2);
  });

  it("starts edit prompts from valid text and fix prompts from broken text", () => {
    const starting = prompts.filter((prompt) => prompt.startingSource !== undefined);
    const fixes = starting.filter((prompt) => prompt.id.includes("fix"));
    expect(fixes).toHaveLength(3);
    for (const prompt of starting) {
      const errors = parse(prompt.startingSource!).diagnostics.filter((item) => item.severity === "error");
      if (prompt.id.includes("fix")) expect(errors.length, prompt.id).toBeGreaterThan(0);
      else expect(errors, prompt.id).toEqual([]);
    }
  });
});

describe("grader", () => {
  it("gives the hand-written answers full marks and missing answers zero", async () => {
    const report = await gradeFolder(PERFECT);
    for (const result of report.results) expect(result.score, result.id).toBe(PERFECT_IDS.includes(result.id) ? 100 : 0);
    expect(report.score).toBe(Math.round((100 * PERFECT_IDS.length) / report.prompts));
    expect(formatReport(report)).toContain("sequence-login");
  });

  it("scores an empty folder as zero", async () => {
    const report = await gradeFolder(mkdtempSync(join(tmpdir(), "dg-eval-")));
    expect(report.score).toBe(0);
    expect(report.results.every((result) => !result.found)).toBe(true);
  });

  it("gives partial credit and zero for answers that do not parse", async () => {
    const folder = mkdtempSync(join(tmpdir(), "dg-eval-"));
    writeFileSync(join(folder, "sequence-login.dg"), "sequence\nbrowser -> auth: POST /login\n");
    writeFileSync(join(folder, "venn-roles.dg"), "venn\nset a\nset b\nset c\nset d\n");
    const report = await gradeFolder(folder);
    const login = report.results.find((result) => result.id === "sequence-login")!;
    expect(login.score).toBeGreaterThan(30);
    expect(login.score).toBeLessThan(100);
    expect(login.features.missing).toEqual(["alt"]);
    const venn = report.results.find((result) => result.id === "venn-roles")!;
    expect([venn.parses, venn.score]).toEqual([false, 0]);
  });
});

describe("stricter grading", () => {
  it("checks facts, not just labels, and reports what cost points", async () => {
    const folder = mkdtempSync(join(tmpdir(), "dg-eval-"));
    writeFileSync(join(folder, "state-order.dg"), 'state "Order"\n[*] -> pending\npending -> paid\npaid -> cancelled\nshipped -> delivered\ndelivered -> [*]\n');
    writeFileSync(join(folder, "quadrant-features.dg"), 'quadrant "Bets"\nx-axis Low -> High\ny-axis Low -> High\ntop-left Quick wins\ntop-right Big bets\nbottom-left Fill-ins\nbottom-right Money pits\nSSO: 0.2, 0.8\nCSV import: 0.5, 0.8\nDark mode: 0.2, 0.2\nOffline sync: 0.8, 0.8\nCustom reports: 0.8, 0.2\n');
    const report = await gradeFolder(folder);
    const state = report.results.find((result) => result.id === "state-order")!;
    expect(state.relations.missing).toContain("link pending → cancel");
    expect(state.parts.correctness).toBeLessThan(40);
    const quadrant = report.results.find((result) => result.id === "quadrant-features")!;
    expect(quadrant.relations.missing).toEqual(["quadrant quick wins → csv"]);
    expect(formatReport(report)).toContain("what cost points:");
  });

  it("penalises lost content in edits", async () => {
    const folder = mkdtempSync(join(tmpdir(), "dg-eval-"));
    writeFileSync(join(folder, "model-edit-cache.dg"), 'model billing\nservice api "Billing API"\nstore cache "Redis"\napi -> cache\n');
    const result = (await gradeFolder(folder)).results.find((item) => item.id === "model-edit-cache")!;
    expect(result.fidelity.missing).toEqual(expect.arrayContaining(["admin", "postgres"]));
    expect(result.parts.fidelity).toBeLessThan(10);
  });
});
