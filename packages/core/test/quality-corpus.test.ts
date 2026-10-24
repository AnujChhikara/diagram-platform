import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { KINDS } from "@dg/model";
import { compile } from "../src/index.ts";
import {
  bundleFor,
  compareBaseline,
  coverage,
  loadCatalog,
  nonFiniteGeometry,
  readBaseline,
  runCase,
  runCorpus,
  SCENARIOS,
  semanticHash,
  summarise,
  type CaseResult,
  type CorpusCase,
} from "../../../scripts/quality-corpus.ts";

const FULL_RUN_TIMEOUT_MS = 240_000;

describe("quality corpus catalog", () => {
  const catalog = loadCatalog();

  it("has at least 100 cases covering every registry kind with four scenarios each", () => {
    expect(catalog.cases.length).toBeGreaterThanOrEqual(100);
    const { byKind, missingKinds, uncoveredScenarios } = coverage(catalog.cases);
    expect(missingKinds).toEqual([]);
    expect(uncoveredScenarios).toEqual([]);
    expect(Object.keys(byKind).sort()).toEqual(Object.keys(KINDS).sort());
    for (const kind of Object.keys(KINDS)) {
      const scenarios = catalog.cases.filter((item) => item.kind === kind).map((item) => item.scenario);
      expect(new Set(scenarios)).toEqual(new Set(SCENARIOS));
    }
  });

  it("uses unique ids and records provenance for every case", () => {
    const ids = catalog.cases.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of catalog.cases) {
      expect(["reused", "authored"]).toContain(item.origin);
      expect(item.description.length).toBeGreaterThan(10);
    }
  });

  it("keeps the reused sources in the existing examples and fixtures", () => {
    for (const item of catalog.cases.filter((entry) => entry.origin === "reused")) {
      expect(item.source.startsWith("examples/") || item.source.startsWith("evals/fixtures/")).toBe(true);
    }
  });
});

describe("quality corpus run", () => {
  let first: { results: CaseResult[]; timing: { totalMs: number } };

  it("compiles, lays out and reports every case with finite positive dimensions", async () => {
    const cases = loadCatalog().cases;
    first = await runCorpus(cases);
    const failed = first.results.filter((result) => result.status === "fail");
    expect(failed.map((result) => `${result.id}: ${result.failures.join(" | ")}`)).toEqual([]);
    for (const result of first.results) {
      expect(Number.isFinite(result.width) && result.width! > 0).toBe(true);
      expect(Number.isFinite(result.height) && result.height! > 0).toBe(true);
      expect(result.semanticHash).toMatch(/^[0-9a-f]{64}$/);
      expect(result.svgHash).toMatch(/^[0-9a-f]{64}$/);
      expect(result.bundle.every((file) => file.endsWith(".dg"))).toBe(true);
    }
    expect(new Set(first.results.map((result) => result.semanticHash)).size).toBe(first.results.length);
    expect(Number.isFinite(first.timing.totalMs)).toBe(true);
  }, FULL_RUN_TIMEOUT_MS);

  it("produces identical semantic and render hashes on a repeated run", async () => {
    const second = await runCorpus(loadCatalog().cases);
    const strip = (results: CaseResult[]) =>
      results.map((result) => ({ id: result.id, bundle: result.bundle, status: result.status, semanticHash: result.semanticHash, svgHash: result.svgHash, severe: result.severe, warnings: result.warnings, categories: result.categories }));
    expect(strip(second.results)).toEqual(strip(first.results));
  }, FULL_RUN_TIMEOUT_MS);

  it("matches the committed baseline without severe regressions or unreviewed meaning changes", () => {
    const baseline = readBaseline();
    expect(baseline).toBeDefined();
    const comparison = compareBaseline(first.results, baseline, true);
    expect(comparison.failures).toEqual([]);
  });

  it("represents each passing case's finding counts accurately and totals them without loss", () => {
    const passing = first.results.filter((result) => result.status === "pass");
    for (const result of passing) {
      const categoryTotal = Object.values(result.categories).reduce((total, count) => total + count, 0);
      expect(categoryTotal).toBe(result.severe! + result.warnings! + result.info!);
    }
    const summary = summarise(first.results);
    expect(summary.severe).toBe(passing.reduce((total, result) => total + result.severe!, 0));
    expect(summary.warnings).toBe(passing.reduce((total, result) => total + result.warnings!, 0));
  });
});

describe("quality corpus failure handling", () => {
  it("reports a missing source as a failed case", async () => {
    const missing: CorpusCase = { id: "x/missing", kind: "flow", scenario: "baseline", origin: "authored", source: "evals/quality-corpus/cases/flow/does-not-exist.dg", description: "missing" };
    const result = await runCase(missing);
    expect(result.status).toBe("fail");
  });

  it("reports a compile error as a failed case, not a quality finding", async () => {
    const root = mkdtempSync(join(tmpdir(), "quality-corpus-"));
    try {
      mkdirSync(join(root, "evals/quality-corpus/cases/flow"), { recursive: true });
      writeFileSync(join(root, "evals/quality-corpus/cases/flow/broken.dg"), "flow \"Broken\"\nstart a \"A\"\nnot-a-statement b\n");
      const broken: CorpusCase = { id: "x/broken", kind: "flow", scenario: "baseline", origin: "authored", source: "evals/quality-corpus/cases/flow/broken.dg", description: "broken" };
      const result = await runCase(broken, root);
      expect(result.status).toBe("fail");
      expect(result.failures[0]).toMatch(/^compile:/);
      expect(result.score).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses to read use targets outside the corpus fixtures", () => {
    const root = mkdtempSync(join(tmpdir(), "quality-corpus-"));
    try {
      mkdirSync(join(root, "evals/quality-corpus/cases/flow"), { recursive: true });
      writeFileSync(join(root, "evals/quality-corpus/cases/flow/escape.dg"), "flow \"Escape\"\nuse ../../../secrets/token.dg\n");
      const { files, problems } = bundleFor(root, "evals/quality-corpus/cases/flow/escape.dg");
      expect(Object.keys(files)).toEqual(["evals/quality-corpus/cases/flow/escape.dg"]);
      expect(problems.length).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

});

describe("quality corpus fixture boundaries", () => {
  const withTree = (run: (root: string, outside: string) => void) => {
    const base = mkdtempSync(join(tmpdir(), "quality-corpus-"));
    try {
      const root = join(base, "root");
      const outside = join(base, "outside");
      mkdirSync(join(root, "evals/quality-corpus/cases/flow"), { recursive: true });
      mkdirSync(join(root, "evals/fixtures"), { recursive: true });
      mkdirSync(outside, { recursive: true });
      writeFileSync(join(outside, "secret.dg"), 'flow "Synthetic outside fixture"\n');
      run(root, outside);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  };

  it("rejects an initial source that leaves the fixture folders before reading it", () => {
    withTree((root, outside) => {
      const relativeOutside = `../${outside.slice(outside.lastIndexOf("/") + 1)}/secret.dg`;
      const lexical = bundleFor(root, relativeOutside);
      expect(lexical.files).toEqual({});
      expect(lexical.problems.length).toBe(1);
      const absolute = bundleFor(root, join(outside, "secret.dg"));
      expect(absolute.files).toEqual({});
      expect(absolute.problems.length).toBe(1);
    });
  });

  it("rejects a dependency that escapes lexically and returns diagnostics without reading it", () => {
    withTree((root) => {
      writeFileSync(join(root, "evals/quality-corpus/cases/flow/escape.dg"), 'flow "Escape"\nuse ../../../../outside/secret.dg\n');
      const { files, problems } = bundleFor(root, "evals/quality-corpus/cases/flow/escape.dg");
      expect(Object.keys(files)).toEqual(["evals/quality-corpus/cases/flow/escape.dg"]);
      expect(problems).toEqual(["use ../../../../outside/secret.dg in evals/quality-corpus/cases/flow/escape.dg points outside the corpus fixtures"]);
    });
  });

  it("rejects a symlinked initial source that resolves outside its fixture folder", () => {
    withTree((root, outside) => {
      symlinkSync(join(outside, "secret.dg"), join(root, "evals/quality-corpus/cases/flow/link.dg"));
      const { files, problems } = bundleFor(root, "evals/quality-corpus/cases/flow/link.dg");
      expect(files).toEqual({});
      expect(problems.length).toBe(1);
      expect(problems[0]).toMatch(/symlink/);
    });
  });

  it("rejects a dependency symlink that resolves outside the fixture folders", () => {
    withTree((root, outside) => {
      symlinkSync(join(outside, "secret.dg"), join(root, "evals/quality-corpus/cases/flow/link.dg"));
      writeFileSync(join(root, "evals/quality-corpus/cases/flow/uses-link.dg"), 'flow "Uses link"\nuse link.dg\n');
      const { files, problems } = bundleFor(root, "evals/quality-corpus/cases/flow/uses-link.dg");
      expect(Object.keys(files)).toEqual(["evals/quality-corpus/cases/flow/uses-link.dg"]);
      expect(problems.length).toBe(1);
      expect(problems[0]).toMatch(/symlink/);
    });
  });

  it("rejects a fixture-root folder symlinked to a sibling folder", () => {
    withTree((root) => {
      mkdirSync(join(root, "private"), { recursive: true });
      writeFileSync(join(root, "private/shared.dg"), 'flow "Private"\n');
      symlinkSync(join(root, "private"), join(root, "examples"));
      const { files, problems } = bundleFor(root, "examples/shared.dg");
      expect(files).toEqual({});
      expect(problems.length).toBe(1);
      expect(problems[0]).toMatch(/symlink/);
    });
  });

  it("rejects a .dg alias that resolves to a non-source file inside a fixture folder", () => {
    withTree((root) => {
      writeFileSync(join(root, "evals/fixtures/data.json"), '{"synthetic": true}\n');
      symlinkSync(join(root, "evals/fixtures/data.json"), join(root, "evals/fixtures/alias.dg"));
      writeFileSync(join(root, "evals/quality-corpus/cases/flow/uses-alias.dg"), 'flow "Uses alias"\nuse ../../../fixtures/alias.dg\n');
      const direct = bundleFor(root, "evals/fixtures/alias.dg");
      expect(direct.files).toEqual({});
      expect(direct.problems.length).toBe(1);
      expect(direct.problems[0]).toMatch(/symlink/);
      const used = bundleFor(root, "evals/quality-corpus/cases/flow/uses-alias.dg");
      expect(Object.keys(used.files)).toEqual(["evals/quality-corpus/cases/flow/uses-alias.dg"]);
      expect(used.problems.length).toBe(1);
    });
  });

  it("still bundles allowed fixtures that several cases reuse", () => {
    withTree((root) => {
      writeFileSync(join(root, "evals/fixtures/shared.dg"), 'flow "Shared"\n');
      writeFileSync(join(root, "evals/quality-corpus/cases/flow/first.dg"), 'flow "First"\nuse ../../../fixtures/shared.dg\n');
      writeFileSync(join(root, "evals/quality-corpus/cases/flow/second.dg"), 'flow "Second"\nuse ../../../fixtures/shared.dg\n');
      for (const source of ["evals/quality-corpus/cases/flow/first.dg", "evals/quality-corpus/cases/flow/second.dg"]) {
        const { files, problems } = bundleFor(root, source);
        expect(problems).toEqual([]);
        expect(Object.keys(files).sort()).toEqual([source, "evals/fixtures/shared.dg"].sort());
      }
    });
  });
});

describe("quality corpus SVG geometry checks", () => {
  it("accepts NaN and Infinity as visible label text", async () => {
    const root = mkdtempSync(join(tmpdir(), "quality-corpus-"));
    try {
      mkdirSync(join(root, "evals/quality-corpus/cases/flow"), { recursive: true });
      writeFileSync(join(root, "evals/quality-corpus/cases/flow/labels.dg"), 'flow "NaN and Infinity"\nstart s "Infinity"\nstep a "NaN"\nend e "Infinity"\ns -> a "NaN"\na -> e "Infinity"\n');
      const label: CorpusCase = { id: "x/labels", kind: "flow", scenario: "baseline", origin: "authored", source: "evals/quality-corpus/cases/flow/labels.dg", description: "labels" };
      const result = await runCase(label, root);
      expect(result.failures).toEqual([]);
      expect(result.status).toBe("pass");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("flags non-finite values only in geometry attributes", () => {
    const valid = '<svg width="10" height="10" viewBox="0 0 10 10"><title>NaN</title><text x="1" y="2" aria-label="Infinity">Infinity</text><style>@font-face{src:url(data:font/woff2;base64,AB+NaN/CD)}</style><path d="M1,2 L3,4" transform="translate(1 2)"/></svg>';
    expect(nonFiniteGeometry(valid)).toEqual([]);
    expect(nonFiniteGeometry('<svg><rect x="NaN" y="0" width="1" height="1"/></svg>')).toEqual(['x="NaN"']);
    expect(nonFiniteGeometry('<svg><path d="M0,0 L Infinity,5"/></svg>')).toEqual(['d="M0,0 L Infinity,5"']);
    expect(nonFiniteGeometry('<svg><g transform="translate(-Infinity 0)"/></svg>')).toEqual(['transform="translate(-Infinity 0)"']);
    expect(nonFiniteGeometry('<svg><rect width="10" height="Infinity"/></svg>')).toEqual(['height="Infinity"']);
    expect(nonFiniteGeometry('<svg><polygon points="0,0 NaN,2"/></svg>')).toEqual(['points="0,0 NaN,2"']);
  });
});

describe("quality corpus semantic hash", () => {
  const BODY = 'start s "Start"\nstep a "Check order"\nend e "Done"\ns -> a\na -> e "ok"\n';
  const hashOf = (text: string) => {
    const compiled = compile({ "variant.dg": text }, "variant.dg");
    expect(compiled.ok).toBe(true);
    expect(compiled.diagnostics).toEqual([]);
    return semanticHash(compiled);
  };

  it("ignores titles, colours and comments but changes with real node or edge edits", () => {
    const base = hashOf(`flow "Deploy"\n${BODY}`);
    expect(hashOf(`flow "A completely different title"\n${BODY}`)).toBe(base);
    expect(hashOf(`flow "Deploy"\n\ncolors {\n  nodeFill "#eef2ff"\n  tone1 "#4c5bd4"\n}\n\n${BODY}`)).toBe(base);
    expect(hashOf(`flow "Deploy"\n# explains the start\n${BODY.replace("step a", "# the check\nstep a")}`)).toBe(base);
    expect(hashOf(`flow "Deploy"\n${BODY.replace('a -> e "ok"', 'a -> s "ok"')}`)).not.toBe(base);
  });
});

describe("quality corpus baseline comparison", () => {
  const base = (overrides: Partial<CaseResult>): CaseResult => ({
    id: "k/a",
    kind: "k",
    scenario: "baseline",
    origin: "authored",
    source: "evals/quality-corpus/cases/k/a.dg",
    bundle: [],
    status: "pass",
    failures: [],
    semanticHash: "s1",
    svgHash: "r1",
    width: 10,
    height: 10,
    score: 90,
    severe: 0,
    warnings: 0,
    info: 0,
    categories: {},
    diagnostics: 0,
    ...overrides,
  });
  const baseline = {
    schema: "dg.quality-corpus-baseline/1" as const,
    rendererVersion: "1",
    cases: { "k/a": { severe: 1, warnings: 0, score: 90, semanticHash: "s1", svgHash: "r1" } },
  };

  it("fails when severe findings rise", () => {
    const comparison = compareBaseline([base({ severe: 2 })], baseline, true);
    expect(comparison.failures.some((line) => line.includes("severe findings rose"))).toBe(true);
  });

  it("reports improvements without failing", () => {
    const comparison = compareBaseline([base({ severe: 0 })], baseline, true);
    expect(comparison.failures).toEqual([]);
    expect(comparison.improvements.length).toBe(1);
  });

  it("fails on meaning changes and on new or removed cases, but only reports render changes", () => {
    expect(compareBaseline([base({ semanticHash: "s2" })], baseline, true).failures.some((line) => line.includes("meaning changed"))).toBe(true);
    expect(compareBaseline([base({ svgHash: "r2" })], baseline, true).renderChanges.length).toBe(1);
    expect(compareBaseline([base({ id: "k/new" })], baseline, true).failures.some((line) => line.includes("not in baseline"))).toBe(true);
    expect(compareBaseline([], baseline, true).failures.some((line) => line.includes("missing from catalog"))).toBe(true);
    expect(compareBaseline([], baseline, false).failures).toEqual([]);
  });
});
