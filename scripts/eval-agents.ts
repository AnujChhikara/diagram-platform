import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { READABILITY_POINTS, canTurn, layoutDirection, compile, layout, layoutNotes, readWorkspace, readability, toSvg, type Compiled, type Readability } from "@dg/core";
import { parse } from "@dg/dsl";
import type { Scene } from "@dg/layout";
import { ICONS, KINDS, type Document, type Edge, type Node, type Step } from "@dg/model";
import { holds, textsOf, visibleNodes, type Relation } from "./eval-relations.ts";

export type Checks = {
  requiredLabels: string[];
  minNodes: number;
  minEdges?: number;
  minSteps?: number;
  mustUse: string[];
  relations: Relation[];
  forbiddenVisible?: string[];
};

export type EvalPrompt = { id: string; prompt: string; expectedKind: string; startingSource?: string; checks: Checks };

export type PromptResult = {
  id: string;
  expectedKind: string;
  kind: string | undefined;
  found: boolean;
  parses: boolean;
  errors: number;
  warnings: number;
  kindOk: boolean;
  labels: { found: number; required: number; missing: string[] };
  structure: { nodes: number; edges: number; steps: number; ok: number; total: number };
  features: { found: string[]; missing: string[] };
  relations: { held: number; total: number; missing: string[] };
  fidelity: { kept: number; total: number; missing: string[] };
  readability?: Readability;
  layoutNotes: string[];
  craft: { points: number; notes: string[] };
  parts: { correctness: number; fidelity: number; readability: number; craft: number };
  renders: boolean;
  score: number;
};

export type Report = { prompts: number; score: number; byKind: Record<string, number>; results: PromptResult[] };

export const WEIGHTS = { kind: 8, labels: 6, structure: 4, relations: 16, features: 6, fidelity: 10, readability: READABILITY_POINTS, craft: 20 } as const;

const PROMPTS_FILE = fileURLToPath(new URL("../evals/prompts.json", import.meta.url));

type Graph = { doc: Document; nodes: Node[]; edges: Edge[] };

function graphOf(compiled: Compiled): Graph {
  const byId = new Map<string, Node>();
  for (const node of [...compiled.used.nodes, ...compiled.doc.nodes]) byId.set(node.id, node);
  return { doc: compiled.doc, nodes: [...byId.values()], edges: [...compiled.used.edges, ...compiled.doc.edges] };
}

function flatSteps(steps: readonly Step[]): Step[] {
  return steps.flatMap((step) => (step.kind === "fragment" ? [step, ...step.branches.flatMap((branch) => flatSteps(branch.steps))] : [step]));
}

function depth(nodes: readonly Node[], node: Node): number {
  const parents = new Map(nodes.map((item) => [item.id, item.parent]));
  let level = 1;
  for (let parent = node.parent; parent !== undefined && level < 50; parent = parents.get(parent)) level++;
  return level;
}

const QUADRANT_SLOTS = ["topLeft", "topRight", "bottomLeft", "bottomRight"];
const ER_ENDS = new Set(["zero-or-one", "zero-or-many", "one-or-many"]);
const UML_ENDS = new Set(["triangle"]);

export const FEATURES: Record<string, (graph: Graph) => boolean> = {
  group: ({ nodes }) => nodes.some((node) => ["group", "boundary", "lane"].includes(node.type) && nodes.some((child) => child.parent === node.id)),
  pin: ({ doc }) => Object.keys(doc.layout?.pins ?? {}).length > 0,
  use: ({ doc }) => doc.uses.length > 0,
  show: ({ doc }) => (doc.view?.show?.length ?? 0) > 0,
  icon: ({ nodes }) => nodes.some((node) => node.icon !== undefined && node.icon in ICONS),
  alt: ({ doc }) => flatSteps(doc.steps ?? []).some((step) => step.kind === "fragment" && step.type === "alt"),
  loop: ({ doc }) => flatSteps(doc.steps ?? []).some((step) => step.kind === "fragment" && step.type === "loop"),
  note: ({ doc }) => flatSteps(doc.steps ?? []).some((step) => step.kind === "note"),
  decision: ({ nodes }) => nodes.some((node) => node.type === "decision" || node.type === "choice"),
  pseudo: ({ nodes }) => nodes.some((node) => node.type === "initial") && nodes.some((node) => node.type === "final"),
  nested: ({ nodes }) => nodes.some((node) => node.type === "state" && nodes.some((child) => child.parent === node.id && child.type === "state")),
  lanes: ({ nodes }) => nodes.filter((node) => node.type === "lane").length >= 2,
  crowsfoot: ({ edges }) => edges.some((edge) => ER_ENDS.has(edge.ends?.from ?? "") || ER_ENDS.has(edge.ends?.to ?? "")),
  keys: ({ nodes }) => nodes.some((node) => node.fields?.some((field) => field.keys?.includes("pk"))) && nodes.some((node) => node.fields?.some((field) => field.keys?.includes("fk"))),
  inheritance: ({ edges }) => edges.some((edge) => UML_ENDS.has(edge.ends?.from ?? "") || UML_ENDS.has(edge.ends?.to ?? "")),
  boundary: ({ nodes }) => nodes.some((node) => node.type === "boundary"),
  tech: ({ nodes }) => nodes.some((node) => node.attrs.tech !== undefined),
  depth3: ({ nodes }) => nodes.some((node) => depth(nodes, node) >= 3),
  after: ({ nodes }) => nodes.some((node) => node.attrs.after !== undefined),
  milestone: ({ nodes }) => nodes.some((node) => node.type === "milestone"),
  start: ({ doc }) => doc.meta?.start !== undefined,
  section: ({ nodes }) => nodes.some((node) => node.type === "section"),
  axes: ({ doc }) => doc.meta?.xLow !== undefined && doc.meta?.yLow !== undefined,
  quadrants: ({ doc }) => QUADRANT_SLOTS.every((slot) => doc.meta?.[slot] !== undefined),
  unit: ({ doc }) => doc.meta?.unit !== undefined,
  "three-sets": ({ nodes }) => nodes.filter((node) => node.type === "set").length === 3,
  overlap: ({ nodes }) => nodes.some((node) => node.type === "overlap" && (node.attrs.sets ?? "").split(",").length >= 2),
};

export function loadPrompts(file = PROMPTS_FILE): EvalPrompt[] {
  const data = JSON.parse(readFileSync(file, "utf8")) as { prompts: EvalPrompt[] };
  for (const prompt of data.prompts) {
    prompt.checks.relations ??= [];
    for (const feature of prompt.checks.mustUse) {
      if (!(feature in FEATURES)) throw new Error(`prompt ${prompt.id} asks for unknown feature "${feature}"`);
    }
  }
  return data.prompts;
}

function haystack(graph: Graph): string {
  const parts: string[] = [];
  for (const node of graph.nodes) {
    parts.push(node.label ?? node.id, node.id, ...Object.values(node.attrs));
    for (const field of node.fields ?? []) parts.push(field.name);
  }
  for (const edge of graph.edges) if (edge.label !== undefined) parts.push(edge.label);
  for (const step of flatSteps(graph.doc.steps ?? [])) {
    if (step.kind === "message" && step.label !== undefined) parts.push(step.label);
    if (step.kind === "note") parts.push(step.text);
    if (step.kind === "fragment") parts.push(...step.branches.map((branch) => branch.guard ?? ""));
  }
  const chart=graph.doc.chart;
  if(chart)parts.push(...(chart.categories??[]),chart.xLabel??"",chart.yLabel??"",chart.unit??"",...chart.series.flatMap(s=>[s.id,s.label??"",JSON.stringify(s.values??s.points)]));
  parts.push(...Object.values(graph.doc.meta ?? {}));
  if (graph.doc.title !== undefined) parts.push(graph.doc.title);
  return parts.join("\n").toLowerCase();
}

function empty(prompt: EvalPrompt, found: boolean, parses = false, errors = 0, kind?: string): PromptResult {
  return {
    id: prompt.id,
    expectedKind: prompt.expectedKind,
    kind,
    found,
    parses,
    errors,
    warnings: 0,
    kindOk: false,
    labels: { found: 0, required: prompt.checks.requiredLabels.length, missing: prompt.checks.requiredLabels },
    structure: { nodes: 0, edges: 0, steps: 0, ok: 0, total: 0 },
    features: { found: [], missing: prompt.checks.mustUse },
    relations: { held: 0, total: prompt.checks.relations.length, missing: prompt.checks.relations.map(describe) },
    fidelity: { kept: 0, total: 0, missing: [] },
    layoutNotes: [],
    craft: { points: 0, notes: [] },
    parts: { correctness: 0, fidelity: 0, readability: 0, craft: 0 },
    renders: false,
    score: 0,
  };
}

function describe(relation: Relation): string {
  return `${relation.type ?? "link"} ${relation.from} → ${relation.to}${relation.label ? ` "${relation.label}"` : ""}${relation.value !== undefined ? ` = ${relation.value}` : ""}`;
}

function display(node: Node): string {
  return (textsOf(node)[0] ?? node.id).toLowerCase();
}

function fidelity(prompt: EvalPrompt, graph: Graph): { kept: number; total: number; missing: string[] } {
  if (prompt.startingSource === undefined) return { kept: 0, total: 0, missing: [] };
  const start = parse(prompt.startingSource).doc;
  const answer = graph.nodes.map(display);
  const nodes = start.nodes.filter((node) => !node.implicit && !["initial", "final", "section"].includes(node.type));
  const missing = nodes.map(display).filter((text) => !answer.some((candidate) => candidate === text || candidate.includes(text)));
  const repairing = prompt.id.includes("fix");
  const edges = repairing
    ? []
    : start.edges.map((edge) => {
        const from = start.nodes.find((node) => node.id === edge.from);
        const to = start.nodes.find((node) => node.id === edge.to);
        return { from: from ? display(from) : edge.from, to: to ? display(to) : edge.to };
      });
  for (const edge of edges) {
    const kept = graph.edges.some((candidate) => {
      const a = graph.nodes.find((node) => node.id === candidate.from);
      const b = graph.nodes.find((node) => node.id === candidate.to);
      return a !== undefined && b !== undefined && display(a).includes(edge.from) && display(b).includes(edge.to);
    });
    if (!kept) missing.push(`${edge.from} → ${edge.to}`);
  }
  const total = nodes.length + edges.length;
  return { kept: total - missing.length, total, missing };
}

const RECORD_KINDS = new Set(["er", "class"]);
const CONTAINER_TYPES = new Set(["group", "boundary", "lane", "section", "initial", "final", "set", "overlap"]);
const GRAPH_LAYOUTS = new Set(["layered", "lanes"]);

function craft(compiled: Compiled, graph: Graph, visible: readonly Node[], warnings: number): { points: number; notes: string[] } {
  const notes: string[] = [];
  let points = WEIGHTS.craft;
  const spec = KINDS[compiled.doc.kind];
  const shown = visible.filter((node) => !CONTAINER_TYPES.has(node.type));
  if (!RECORD_KINDS.has(compiled.doc.kind)) {
    const raw = shown.filter((node) => node.label === undefined && (/_/.test(node.id) || /[a-z][A-Z]/.test(node.id)));
    if (raw.length > 0) notes.push(`raw ids shown as labels: ${raw.map((node) => node.id).join(", ")}`);
    points -= Math.min(9, raw.length * 3);
  }
  if (warnings > 0) notes.push(`${warnings} warning${warnings === 1 ? "" : "s"}`);
  points -= Math.min(6, warnings * 3);
  if (compiled.doc.title === undefined) {
    notes.push("no title");
    points -= 2;
  }
  if (GRAPH_LAYOUTS.has(spec.layout)) {
    const connected = new Set(graph.edges.flatMap((edge) => [edge.from, edge.to]));
    const orphans = shown.filter((node) => !connected.has(node.id) && !graph.nodes.some((child) => child.parent === node.id));
    if (orphans.length > 0) notes.push(`unconnected: ${orphans.map((node) => node.id).join(", ")}`);
    points -= Math.min(4, orphans.length * 2);
  }
  const seen = new Map<string, number>();
  for (const node of shown) seen.set(display(node), (seen.get(display(node)) ?? 0) + 1);
  const duplicates = [...seen].filter(([, count]) => count > 1).map(([text]) => text);
  if (duplicates.length > 0) notes.push(`duplicate labels: ${duplicates.join(", ")}`);
  points -= Math.min(4, duplicates.length * 2);
  return { points: Math.max(0, points), notes };
}

export async function gradeAnswer(prompt: EvalPrompt, folder: string): Promise<PromptResult> {
  const path = join(folder, `${prompt.id}.dg`);
  if (!existsSync(path)) return empty(prompt, false);
  let compiled: Compiled;
  try {
    const workspace = readWorkspace({ path });
    compiled = compile(workspace.files, workspace.entry);
  } catch {
    return empty(prompt, true);
  }
  const errors = compiled.diagnostics.filter((item) => item.severity === "error").length;
  const warnings = compiled.diagnostics.length - errors;
  if (errors > 0) return { ...empty(prompt, true, false, errors, compiled.doc.kind), warnings };
  const graph = graphOf(compiled);
  const text = haystack(graph);
  const missing = prompt.checks.requiredLabels.filter((label) => !text.includes(label.toLowerCase()));
  const steps = flatSteps(compiled.doc.steps ?? []).filter((step) => step.kind === "message").length;
  const minimums: [number, number][] = [[graph.nodes.filter((node) => !["initial", "final"].includes(node.type)).length, prompt.checks.minNodes]];
  if (prompt.checks.minEdges !== undefined) minimums.push([graph.edges.length, prompt.checks.minEdges]);
  if (prompt.checks.minSteps !== undefined) minimums.push([steps, prompt.checks.minSteps]);
  const structureOk = minimums.filter(([actual, minimum]) => actual >= minimum).length;
  const featuresFound = prompt.checks.mustUse.filter((feature) => FEATURES[feature]!(graph));
  let renders = false;
  let scene: Scene | undefined;
  try {
    scene = await layout(compiled);
    toSvg(scene, "light");
    renders = true;
  } catch {
    renders = false;
  }
  const kindOk = compiled.doc.kind === prompt.expectedKind;
  const required = prompt.checks.requiredLabels.length;
  const fraction = (part: number, whole: number): number => (whole === 0 ? 1 : part / whole);
  const relations = prompt.checks.relations;
  const failed = relations.filter((relation) => !holds(graph, relation));
  const visible = visibleNodes(graph, compiled.used);
  const forbidden = (prompt.checks.forbiddenVisible ?? []).filter((text) => visible.some((node) => display(node).includes(text)));
  const kept = fidelity(prompt, graph);
  const quality = scene ? readability(scene) : undefined;
  const crafted = craft(compiled, graph, visible, warnings);
  const correctness =
    (kindOk ? WEIGHTS.kind : 0) +
    WEIGHTS.labels * fraction(required - missing.length, required) +
    WEIGHTS.structure * fraction(structureOk, minimums.length) +
    WEIGHTS.relations * fraction(relations.length - failed.length, relations.length) * (forbidden.length > 0 ? 0.5 : 1) +
    WEIGHTS.features * fraction(featuresFound.length, prompt.checks.mustUse.length);
  const parts = {
    correctness: Math.round(correctness),
    fidelity: Math.round(WEIGHTS.fidelity * fraction(kept.kept, kept.total)),
    readability: renders && quality ? Math.round(WEIGHTS.readability - quality.penalty) : 0,
    craft: crafted.points,
  };
  const result: PromptResult = {
    id: prompt.id,
    expectedKind: prompt.expectedKind,
    kind: compiled.doc.kind,
    found: true,
    parses: true,
    errors,
    warnings,
    kindOk,
    labels: { found: required - missing.length, required, missing },
    structure: { nodes: graph.nodes.length, edges: graph.edges.length, steps, ok: structureOk, total: minimums.length },
    features: { found: featuresFound, missing: prompt.checks.mustUse.filter((feature) => !featuresFound.includes(feature)) },
    relations: { held: relations.length - failed.length, total: relations.length, missing: [...failed.map(describe), ...forbidden.map((text) => `should not show ${text}`)] },
    fidelity: kept,
    layoutNotes: scene && quality ? layoutNotes(scene, canTurn(compiled), quality, layoutDirection(compiled)) : [],
    craft: crafted,
    parts,
    renders,
    score: parts.correctness + parts.fidelity + parts.readability + parts.craft,
  };
  if (quality) result.readability = quality;
  return result;
}

export async function gradeFolder(folder: string, prompts = loadPrompts()): Promise<Report> {
  const results: PromptResult[] = [];
  for (const prompt of prompts) results.push(await gradeAnswer(prompt, folder));
  const average = (list: readonly PromptResult[]): number => (list.length === 0 ? 0 : Math.round(list.reduce((sum, item) => sum + item.score, 0) / list.length));
  const kinds = [...new Set(prompts.map((prompt) => prompt.expectedKind))];
  const byKind = Object.fromEntries(kinds.map((kind) => [kind, average(results.filter((result) => result.expectedKind === kind))]));
  return { prompts: prompts.length, score: average(results), byKind, results };
}

export function formatReport(report: Report): string {
  const rows = [["id", "kind", "facts", "correct/40", "kept/10", "readable/30", "craft/20", "score"]];
  for (const result of report.results) {
    rows.push([
      result.id,
      result.found ? (result.kindOk ? "ok" : `${result.kind ?? "?"}`) : "missing",
      result.parses ? `${result.relations.held}/${result.relations.total}` : "-",
      String(result.parts.correctness),
      result.fidelity.total === 0 ? "-" : String(result.parts.fidelity),
      String(result.parts.readability),
      String(result.parts.craft),
      String(result.score),
    ]);
  }
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  const lines = rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd());
  const kinds = Object.entries(report.byKind).map(([kind, score]) => `${kind} ${score}`).join(", ");
  const problems = report.results.flatMap((result) => {
    const notes = [
      ...(result.found ? [] : ["no answer"]),
      ...(result.parses || !result.found ? [] : [`${result.errors} error(s)`]),
      ...result.relations.missing.map((text) => `missing ${text}`),
      ...result.fidelity.missing.map((text) => `lost ${text}`),
      ...result.craft.notes,
      ...result.layoutNotes,
    ];
    return notes.length === 0 ? [] : [`  ${result.id}: ${notes.join("; ")}`];
  });
  const parts = (["correctness", "fidelity", "readability", "craft"] as const).map((part) => `${part} ${Math.round(report.results.reduce((sum, result) => sum + result.parts[part], 0) / Math.max(1, report.results.length))}`).join(", ");
  return [...lines, "", `overall ${report.score}/100 across ${report.prompts} prompts`, `by part: ${parts}`, `by kind: ${kinds}`, "", "what cost points:", ...problems].join("\n") + "\n";
}

async function main(argv: readonly string[]): Promise<number> {
  const json = argv.includes("--json");
  const folder = argv.find((argument) => !argument.startsWith("--"));
  if (folder === undefined || !existsSync(folder) || !statSync(folder).isDirectory()) {
    process.stderr.write("usage: node scripts/eval-agents.ts <answers-folder> [--json]\n");
    return 2;
  }
  const report = await gradeFolder(resolve(folder));
  process.stdout.write(json ? `${JSON.stringify(report, null, 2)}\n` : formatReport(report));
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
