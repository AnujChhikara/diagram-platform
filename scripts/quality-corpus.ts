import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compile, layout, normalisePath, paletteOf, qualityReport, RENDERER_VERSION, toSvg, type Compiled, type Files, type QualityReport } from "@dg/core";
import { KINDS } from "@dg/model";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const CATALOG_PATH = join(REPO_ROOT, "evals/quality-corpus/catalog.json");
export const BASELINE_PATH = join(REPO_ROOT, "evals/quality-corpus/baseline.json");

export const SCENARIOS = ["baseline", "long-labels", "dense", "structure"] as const;
export type Scenario = (typeof SCENARIOS)[number];

export type CorpusCase = {
  id: string;
  kind: string;
  scenario: Scenario;
  origin: "reused" | "authored";
  source: string;
  description: string;
};

export type Catalog = { version: 1; cases: CorpusCase[] };

export type CaseResult = {
  id: string;
  kind: string;
  scenario: string;
  origin: string;
  source: string;
  bundle: string[];
  status: "pass" | "fail";
  failures: string[];
  semanticHash: string | null;
  svgHash: string | null;
  width: number | null;
  height: number | null;
  score: number | null;
  severe: number | null;
  warnings: number | null;
  info: number | null;
  categories: Record<string, number>;
  diagnostics: number;
};

export type Baseline = {
  schema: "dg.quality-corpus-baseline/1";
  rendererVersion: string;
  cases: Record<string, { severe: number; warnings: number; score: number; semanticHash: string; svgHash: string }>;
};

export type Comparison = {
  baseline: boolean;
  failures: string[];
  improvements: string[];
  renderChanges: string[];
};

export type Timing = { totalMs: number; perCaseMs: Record<string, number> };

const SOURCE_ROOTS = ["examples/", "evals/fixtures/", "evals/quality-corpus/"] as const;
const AUTHORED_ROOT = "evals/quality-corpus/cases/";
const USE_LINE = /^\s*use\s+(\S+)\s*$/gm;
const MAX_BUNDLE_FILES = 64;

export class CatalogError extends Error {}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
}

/** Hash of what the diagram means: nodes, edges, steps, view, chart and layout hints. Titles, colours, metadata and comments are excluded. */
export function semanticHash(compiled: Compiled): string {
  const { doc, used } = compiled;
  return hash(stableStringify(withoutComments({
    kind: doc.kind,
    nodes: doc.nodes,
    edges: doc.edges,
    steps: doc.steps,
    view: doc.view,
    chart: doc.chart,
    layout: doc.layout,
    used: { nodes: used.nodes, edges: used.edges },
  })));
}

/** Source comments attach to nodes, edges, steps and fields as `comments` string arrays. Attribute values are strings, so they are never removed. */
function withoutComments(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutComments);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, item]) => !(key === "comments" && Array.isArray(item)))
      .map(([key, item]) => [key, withoutComments(item)]),
  );
}

export function loadCatalog(path = CATALOG_PATH): Catalog {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as Catalog;
  const problems: string[] = [];
  if (parsed.version !== 1) problems.push(`unsupported catalog version ${String(parsed.version)}`);
  const seen = new Set<string>();
  for (const item of parsed.cases) {
    if (seen.has(item.id)) problems.push(`duplicate id ${item.id}`);
    seen.add(item.id);
    if (!(item.kind in KINDS)) problems.push(`${item.id}: unknown kind ${item.kind}`);
    if (!(SCENARIOS as readonly string[]).includes(item.scenario)) problems.push(`${item.id}: unknown scenario ${item.scenario}`);
    if (item.origin === "reused") {
      if (!SOURCE_ROOTS.some((root) => item.source.startsWith(root)) || item.source.startsWith(AUTHORED_ROOT)) problems.push(`${item.id}: reused source must come from examples/ or evals/fixtures/`);
    } else if (item.origin === "authored") {
      if (!item.source.startsWith(AUTHORED_ROOT)) problems.push(`${item.id}: authored source must be under ${AUTHORED_ROOT}`);
    } else {
      problems.push(`${item.id}: origin must be reused or authored`);
    }
    if (!item.source.endsWith(".dg") || item.source.includes("..")) problems.push(`${item.id}: source must be a relative .dg path without ..`);
    if (!existsSync(join(REPO_ROOT, item.source))) problems.push(`${item.id}: source ${item.source} does not exist`);
  }
  if (problems.length > 0) throw new CatalogError(`invalid catalog ${path}:\n  ${problems.join("\n  ")}`);
  return parsed;
}

export function coverage(cases: readonly CorpusCase[]): { byKind: Record<string, number>; missingKinds: string[]; uncoveredScenarios: string[] } {
  const byKind: Record<string, number> = {};
  for (const item of cases) byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
  const missingKinds = Object.keys(KINDS).filter((kind) => !(kind in byKind));
  const uncoveredScenarios = Object.keys(KINDS).filter((kind) => {
    const scenarios = new Set(cases.filter((item) => item.kind === kind).map((item) => item.scenario));
    return scenarios.size < SCENARIOS.length;
  });
  return { byKind, missingKinds, uncoveredScenarios };
}

type Fixture = { kind: "file"; name: string; path: string } | { kind: "missing" } | { kind: "outside"; reason: string };

function within(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** Checks a relative corpus path lexically, then by real path, before any file is read. A symlink that leaves its fixture folder counts as outside. */
function resolveFixture(root: string, relativePath: string): Fixture {
  const lexicallyOutside: Fixture = { kind: "outside", reason: "points outside the corpus fixtures" };
  if (isAbsolute(relativePath) || relativePath.split("/").includes("..") || !relativePath.endsWith(".dg")) return lexicallyOutside;
  const name = normalisePath(relativePath);
  const prefix = SOURCE_ROOTS.find((item) => name.startsWith(item));
  if (prefix === undefined) return lexicallyOutside;
  const onDisk = join(root, name);
  if (!existsSync(onDisk)) return { kind: "missing" };
  const realRoot = realpathSync(root);
  const realFolder = realpathSync(join(root, prefix));
  const realFile = realpathSync(onDisk);
  if (realFolder !== resolve(realRoot, prefix) || !within(realFolder, realFile)) return { kind: "outside", reason: "resolves outside the corpus fixtures through a symlink" };
  if (!realFile.endsWith(".dg")) return { kind: "outside", reason: "resolves through a symlink to a non-.dg file" };
  return { kind: "file", name, path: realFile };
}

/** Reads the case source and every `use` it reaches, keyed by repo-relative path. Only corpus fixture folders may be read. */
export function bundleFor(root: string, source: string): { files: Files; problems: string[] } {
  const files: Record<string, string> = {};
  const problems: string[] = [];
  const first = resolveFixture(root, source);
  if (first.kind === "missing") return { files, problems: [`source ${source} not found`] };
  if (first.kind === "outside") return { files, problems: [`source ${source} ${first.reason}`] };
  files[first.name] = readFileSync(first.path, "utf8");
  const pending = [first.name];
  while (pending.length > 0) {
    const name = pending.pop()!;
    for (const match of (files[name] ?? "").matchAll(USE_LINE)) {
      const used = normalisePath(match[1]!, name);
      if (files[used] !== undefined) continue;
      if (Object.keys(files).length >= MAX_BUNDLE_FILES) {
        problems.push(`bundle exceeds ${MAX_BUNDLE_FILES} files`);
        return { files, problems };
      }
      const target = resolveFixture(root, used);
      if (target.kind === "outside") {
        problems.push(`use ${match[1]} in ${name} ${target.reason}`);
        continue;
      }
      if (target.kind === "missing") continue;
      files[target.name] = readFileSync(target.path, "utf8");
      pending.push(target.name);
    }
  }
  return { files, problems };
}

function failed(item: CorpusCase, bundle: string[], failures: string[], extra: Partial<CaseResult> = {}): CaseResult {
  return {
    id: item.id,
    kind: item.kind,
    scenario: item.scenario,
    origin: item.origin,
    source: item.source,
    bundle,
    status: "fail",
    failures,
    semanticHash: null,
    svgHash: null,
    width: null,
    height: null,
    score: null,
    severe: null,
    warnings: null,
    info: null,
    categories: {},
    diagnostics: 0,
    ...extra,
  };
}

const NON_FINITE = /(^|[^A-Za-z])(NaN|Infinity)([^A-Za-z]|$)/;
const SVG_SIZE = /<svg[^>]*\swidth="([^"]+)"[^>]*\sheight="([^"]+)"/;
const SVG_TAG = /<[A-Za-z][\w:-]*([^>]*)>/g;
const SVG_ATTRIBUTE = /\s([\w:-]+)="([^"]*)"/g;
const GEOMETRY_ATTRIBUTES = new Set([
  "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry", "dx", "dy", "width", "height", "viewBox", "d", "points", "transform",
  "refX", "refY", "markerWidth", "markerHeight", "stroke-width", "font-size",
]);

/** Geometry attributes (positions, sizes, paths, transforms) holding NaN or Infinity. Text, titles, labels and embedded fonts are not checked. */
export function nonFiniteGeometry(svg: string): string[] {
  const found: string[] = [];
  for (const tag of svg.matchAll(SVG_TAG)) {
    for (const attribute of tag[1]!.matchAll(SVG_ATTRIBUTE)) {
      if (GEOMETRY_ATTRIBUTES.has(attribute[1]!) && NON_FINITE.test(attribute[2]!)) found.push(`${attribute[1]}="${attribute[2]}"`);
    }
  }
  return found;
}

export async function runCase(item: CorpusCase, root = REPO_ROOT): Promise<CaseResult> {
  const { files, problems } = bundleFor(root, item.source);
  const bundle = Object.keys(files).sort();
  if (problems.length > 0) return failed(item, bundle, problems);
  const compiled = compile(files, item.source);
  const diagnostics = compiled.diagnostics;
  if (!compiled.ok || diagnostics.length > 0) {
    const codes = diagnostics.map((diagnostic) => `${diagnostic.code} ${diagnostic.message}`);
    return failed(item, bundle, [`compile: ${codes.length > 0 ? codes.join("; ") : "not ok"}`], { diagnostics: diagnostics.length });
  }
  let scene;
  try {
    scene = await layout(compiled);
  } catch (error) {
    return failed(item, bundle, [`layout threw: ${(error as Error).message}`]);
  }
  if (!(Number.isFinite(scene.width) && Number.isFinite(scene.height) && scene.width > 0 && scene.height > 0)) {
    return failed(item, bundle, [`invalid scene size ${scene.width}x${scene.height}`]);
  }
  const svg = toSvg(scene, "auto", { palette: paletteOf(compiled.doc.colors) });
  const size = SVG_SIZE.exec(svg);
  const width = size ? Number(size[1]) : Number.NaN;
  const height = size ? Number(size[2]) : Number.NaN;
  if (!(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0)) {
    return failed(item, bundle, [`svg size is not finite and positive: ${size?.[1] ?? "?"}x${size?.[2] ?? "?"}`]);
  }
  const nonFinite = nonFiniteGeometry(svg);
  if (nonFinite.length > 0) return failed(item, bundle, [`svg contains NaN or Infinity in geometry: ${nonFinite.slice(0, 3).join(", ")}`]);
  if (svg.includes("dg-source")) return failed(item, bundle, ["svg embeds source metadata"]);
  const report: QualityReport = qualityReport(scene, compiled.doc.colors);
  const categories: Record<string, number> = {};
  for (const finding of report.findings) categories[finding.category] = (categories[finding.category] ?? 0) + 1;
  const sorted = Object.fromEntries(Object.entries(categories).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return {
    id: item.id,
    kind: item.kind,
    scenario: item.scenario,
    origin: item.origin,
    source: item.source,
    bundle,
    status: "pass",
    failures: [],
    semanticHash: semanticHash(compiled),
    svgHash: hash(svg),
    width,
    height,
    score: report.score,
    severe: report.summary.errors,
    warnings: report.summary.warnings,
    info: report.summary.info,
    categories: sorted,
    diagnostics: 0,
  };
}

export async function runCorpus(cases: readonly CorpusCase[], root = REPO_ROOT): Promise<{ results: CaseResult[]; timing: Timing }> {
  const started = performance.now();
  const results: CaseResult[] = [];
  const perCaseMs: Record<string, number> = {};
  for (const item of cases) {
    const caseStarted = performance.now();
    results.push(await runCase(item, root));
    perCaseMs[item.id] = Math.round((performance.now() - caseStarted) * 10) / 10;
  }
  return { results, timing: { totalMs: Math.round((performance.now() - started) * 10) / 10, perCaseMs } };
}

export function toBaseline(results: readonly CaseResult[]): Baseline {
  const failedCases = results.filter((result) => result.status === "fail");
  if (failedCases.length > 0) throw new Error(`refusing to write a baseline with failed cases: ${failedCases.map((result) => result.id).join(", ")}`);
  const cases: Baseline["cases"] = {};
  for (const result of [...results].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    cases[result.id] = {
      severe: result.severe!,
      warnings: result.warnings!,
      score: result.score!,
      semanticHash: result.semanticHash!,
      svgHash: result.svgHash!,
    };
  }
  return { schema: "dg.quality-corpus-baseline/1", rendererVersion: RENDERER_VERSION, cases };
}

/**
 * Severe counts may not rise without a baseline update. Improvements are reported, not failed. Semantic (source meaning) changes
 * need a reviewed baseline update. Render-only changes are informational.
 */
export function compareBaseline(results: readonly CaseResult[], baseline: Baseline | undefined, fullRun: boolean): Comparison {
  const failures: string[] = [];
  const improvements: string[] = [];
  const renderChanges: string[] = [];
  if (baseline === undefined) {
    return { baseline: false, failures: ["no baseline file: review the corpus, then run with --update-baseline"], improvements, renderChanges };
  }
  for (const result of results) {
    if (result.status === "fail") failures.push(`${result.id}: failed (${result.failures.join(" | ")})`);
    const known = baseline.cases[result.id];
    if (known === undefined) {
      failures.push(`${result.id}: not in baseline (review, then run with --update-baseline)`);
      continue;
    }
    if (result.status !== "pass") continue;
    if (result.severe! > known.severe) failures.push(`${result.id}: severe findings rose from ${known.severe} to ${result.severe} (review, then update baseline)`);
    if (result.severe! < known.severe) improvements.push(`${result.id}: severe findings fell from ${known.severe} to ${result.severe}`);
    if (result.semanticHash !== known.semanticHash) failures.push(`${result.id}: diagram meaning changed (review, then update baseline)`);
    if (result.svgHash !== known.svgHash) renderChanges.push(`${result.id}: rendered SVG changed (score ${known.score} -> ${result.score})`);
  }
  if (fullRun) {
    const present = new Set(results.map((result) => result.id));
    for (const id of Object.keys(baseline.cases)) if (!present.has(id)) failures.push(`${id}: in baseline but missing from catalog`);
  }
  return { baseline: true, failures, improvements, renderChanges };
}

export function readBaseline(path = BASELINE_PATH): Baseline | undefined {
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, "utf8")) as Baseline;
}

export function summarise(results: readonly CaseResult[]) {
  const byKind: Record<string, { cases: number; passed: number; severe: number; warnings: number }> = {};
  for (const result of results) {
    const entry = (byKind[result.kind] ??= { cases: 0, passed: 0, severe: 0, warnings: 0 });
    entry.cases += 1;
    if (result.status === "pass") entry.passed += 1;
    entry.severe += result.severe ?? 0;
    entry.warnings += result.warnings ?? 0;
  }
  return {
    cases: results.length,
    passed: results.filter((result) => result.status === "pass").length,
    failed: results.filter((result) => result.status === "fail").length,
    severe: results.reduce((total, result) => total + (result.severe ?? 0), 0),
    warnings: results.reduce((total, result) => total + (result.warnings ?? 0), 0),
    byKind,
  };
}

type Options = { kind?: string; id?: string; json: boolean; out?: string; baseline: string; updateBaseline: boolean; compare: boolean };

function parseArgs(argv: string[]): Options {
  const options: Options = { json: false, baseline: BASELINE_PATH, updateBaseline: false, compare: true };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    const value = () => {
      const next = argv[++index];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === "--kind") options.kind = value();
    else if (arg === "--case") options.id = value();
    else if (arg === "--json") options.json = true;
    else if (arg === "--out") options.out = value();
    else if (arg === "--baseline") options.baseline = resolve(value());
    else if (arg === "--update-baseline") options.updateBaseline = true;
    else if (arg === "--no-compare") options.compare = false;
    else if (arg === "--help") throw new Error(USAGE);
    else throw new Error(`unknown option ${arg}\n${USAGE}`);
  }
  return options;
}

const USAGE = `usage: node scripts/quality-corpus.ts [--kind <kind>] [--case <id>] [--json] [--out <file.json>]
                                   [--baseline <file>] [--no-compare] [--update-baseline]
Runs the quality corpus sequentially. Without --out nothing is written to disk.
--update-baseline rewrites the baseline; it needs a full run with every case passing.`;

function humanSummary(results: CaseResult[], comparison: Comparison, timing: Timing, selection: string): string {
  const summary = summarise(results);
  const lines: string[] = [];
  const verdict = comparison.failures.length === 0 && summary.failed === 0 ? "PASS" : "FAIL";
  lines.push(`Quality corpus ${verdict}: ${summary.passed}/${summary.cases} cases pass, ${summary.severe} severe, ${summary.warnings} warnings (${selection}, renderer ${RENDERER_VERSION})`);
  lines.push("");
  lines.push(`${"kind".padEnd(14)}${"cases".padStart(6)}${"pass".padStart(6)}${"severe".padStart(8)}${"warn".padStart(6)}`);
  for (const [kind, entry] of Object.entries(summary.byKind)) {
    lines.push(`${kind.padEnd(14)}${String(entry.cases).padStart(6)}${String(entry.passed).padStart(6)}${String(entry.severe).padStart(8)}${String(entry.warnings).padStart(6)}`);
  }
  const failures = [...results.filter((result) => result.status === "fail").map((result) => `${result.id}: ${result.failures.join(" | ")}`), ...comparison.failures];
  if (failures.length > 0) {
    lines.push("", `Failures (${failures.length}):`, ...failures.map((line) => `  - ${line}`));
  }
  if (comparison.improvements.length > 0) lines.push("", `Improvements (${comparison.improvements.length}):`, ...comparison.improvements.map((line) => `  - ${line}`));
  if (comparison.renderChanges.length > 0) lines.push("", `Rendered output changed, informational (${comparison.renderChanges.length}):`, ...comparison.renderChanges.map((line) => `  - ${line}`));
  lines.push("", `Timing (measured wall clock, never compared to baselines): ${timing.totalMs} ms total for ${results.length} cases`);
  return lines.join("\n");
}

async function main(argv: string[]): Promise<number> {
  let options: Options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
  const catalog = loadCatalog();
  const fullRun = options.kind === undefined && options.id === undefined;
  let cases = catalog.cases.filter((item) => (options.kind === undefined || item.kind === options.kind) && (options.id === undefined || item.id === options.id));
  if (options.kind !== undefined && !(options.kind in KINDS)) {
    console.error(`unknown kind ${options.kind}`);
    return 2;
  }
  if (cases.length === 0) {
    console.error("no corpus case matches the selection");
    return 2;
  }
  const { results, timing } = await runCorpus(cases);
  const selection = fullRun ? "all cases" : [options.kind && `kind ${options.kind}`, options.id && `case ${options.id}`].filter(Boolean).join(", ");

  if (options.updateBaseline) {
    if (!fullRun) {
      console.error("--update-baseline needs a full run: remove --kind and --case");
      return 2;
    }
    const failedCases = results.filter((result) => result.status === "fail");
    if (failedCases.length > 0) {
      console.error(`refusing to update the baseline: ${failedCases.map((result) => result.id).join(", ")} failed`);
      return 1;
    }
    const previous = readBaseline(options.baseline);
    const next = toBaseline(results);
    const comparison = compareBaseline(results, previous, true);
    writeFileSync(options.baseline, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`baseline written: ${Object.keys(next.cases).length} cases -> ${options.baseline}`);
    for (const line of comparison.failures.filter((item) => item.includes("rose") || item.includes("meaning") || item.includes("not in baseline"))) console.log(`review: ${line}`);
    return 0;
  }

  const comparison: Comparison = options.compare
    ? compareBaseline(results, readBaseline(options.baseline), fullRun)
    : { baseline: false, failures: [], improvements: [], renderChanges: [] };
  if (fullRun) {
    const { missingKinds, uncoveredScenarios } = coverage(catalog.cases);
    if (missingKinds.length > 0) comparison.failures.push(`kinds without a corpus case: ${missingKinds.join(", ")}`);
    if (uncoveredScenarios.length > 0) comparison.failures.push(`kinds missing a scenario: ${uncoveredScenarios.join(", ")}`);
  }

  const report = {
    schema: "dg.quality-corpus/1",
    rendererVersion: RENDERER_VERSION,
    catalog: { path: "evals/quality-corpus/catalog.json", cases: catalog.cases.length, kinds: Object.keys(KINDS).length },
    selection: { kind: options.kind ?? null, case: options.id ?? null },
    summary: summarise(results),
    cases: results,
    comparison: { ...comparison, baselinePath: options.compare ? options.baseline : null },
    timing: { note: "wall-clock measurement; never compared to baselines", ...timing },
  };
  if (options.out !== undefined) writeFileSync(resolve(options.out), `${JSON.stringify(report, null, 2)}\n`);
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else console.log(humanSummary(results, comparison, timing, selection));
  const failed = comparison.failures.length > 0 || results.some((result) => result.status === "fail");
  return failed ? 1 : 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
