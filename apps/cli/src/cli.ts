import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync, type Stats } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import {
  InputError,
  LayoutOptimizationLimitError,
  ModelError,
  SourceError,
  buildReference,
  compile,
  docsScale,
  effectiveScale,
  findPreset,
  isFormatSupported,
  kindReference,
  layout,
  listIcons,
  listKinds,
  listPresets,
  optimizeLayout,
  paletteOf,
  canTurn,
  layoutNotes,
  layoutDirection,
  qualityPreview,
  qualityReport,
  readEmbeddedSource,
  readWorkspace,
  resolvePreset,
  sourcePayload,
  toJpeg,
  toMermaid,
  toPdf,
  toPng,
  toSvg,
  type Compiled,
  type ExportFormat,
  type LayoutOptimizationResult,
  type PlacementQuality,
  type QualityTarget,
} from "@dg/core";
import { formatDiagnostic, print } from "@dg/dsl";
import { MermaidError } from "@dg/mermaid";
import { IMPORT_FORMATS, ImportError, formatForFile, importDiagram, type ImportFormat } from "@dg/importers";
import { KINDS, type DiagramKind } from "@dg/model";
import { EMBEDDED_FILE_MAX_BYTES } from "@dg/export/source-limits";

export type Io = { cwd: string; out: (text: string) => void; err: (text: string) => void; stdin: () => string };

export const EXIT_OK = 0;
export const EXIT_PROBLEMS = 1;
export const EXIT_USAGE = 2;

const SKIPPED_FOLDERS = new Set(["node_modules", ".git", "dist", "out", ".claude"]);
const FORMATS = ["svg", "png", "jpeg", "pdf", "docs", "mermaid", "json"] as const;
const THEMES = ["auto", "light", "dark"] as const;
const EXTENSION: Record<(typeof FORMATS)[number], string> = { svg: ".svg", png: ".png", jpeg: ".jpg", pdf: ".pdf", docs: ".docs.png", mermaid: ".mmd", json: ".json" };
const FORMAT_FOR_EXTENSION: Record<string, (typeof FORMATS)[number]> = { ".svg": "svg", ".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg", ".pdf": "pdf" };

export const USAGE = `dg: diagrams as code

Usage
  dg render <file.dg> [-o out.svg|.png|.jpg|.pdf] [--theme auto|light|dark] [--scale 2] [--preset id] [--transparent] [--margin n] [--no-source] [--no-fonts]
  dg export <file.dg> --format svg|png|jpeg|pdf|docs|mermaid|json [-o out|-] [--theme ...] [--scale ...] [--preset id] [--transparent] [--margin n] [--no-source] [--no-fonts]
  dg quality <file.dg> [--target docs|slides|a4|letter|confluence|notion|github] [--theme light|dark|both] [--json]
  dg optimize <file.dg> [--preset id] [--json]
  dg presets
  dg fmt [paths...] [--check]
  dg validate [paths...] [--json]
  dg check [paths...] [--write]
  dg import <file.mmd|.puml|.drawio|.d2|-> [-f mermaid|plantuml|drawio|d2] [-o out.dg|-]
  dg source <file.svg|file.png> [-o folder|-]
  dg kinds
  dg icons [words...]
  dg reference [kind]

Paths default to the current folder; folders are searched for .dg files.
render writes <file>.svg next to the source unless -o is given; the -o extension picks SVG, PNG, JPEG or PDF.
SVG and PNG files carry the diagram's source (PDFs attach the .dg files); --no-source leaves it out. dg source gets it back.
SVGs embed the subset of Inter they use, so they look the same everywhere; --no-fonts leaves it out.
Presets choose destination-aware defaults; run dg presets to list them. Unsupported host+format pairs are rejected with the reason.
check compares every .dg file that has a committed .svg beside it with a fresh render, and fails when the SVG is stale.
Exit codes: 0 fine, 1 problems found, 2 bad usage.
`;

class UsageError extends Error {}

function findDiagrams(paths: readonly string[], cwd: string): string[] {
  const found: string[] = [];
  const walk = (path: string): void => {
    const stats = statSync(path);
    if (stats.isFile()) {
      if (path.endsWith(".dg")) found.push(path);
      return;
    }
    for (const entry of readdirSync(path).sort()) {
      if (SKIPPED_FOLDERS.has(entry)) continue;
      walk(join(path, entry));
    }
  };
  for (const raw of paths.length > 0 ? paths : ["."]) {
    const path = resolve(cwd, raw);
    if (!existsSync(path)) throw new UsageError(`no such file or folder: ${raw}`);
    walk(path);
  }
  return found;
}

function compileFile(path: string): Compiled {
  const workspace = readWorkspace({ path });
  return compile(workspace.files, workspace.entry);
}

function report(io: Io, cwd: string, path: string, compiled: Compiled): boolean {
  for (const item of compiled.diagnostics) io.err(`${formatDiagnostic(relative(cwd, path) || path, item)}\n`);
  return compiled.ok;
}

function needFile(positionals: string[], command: string): string {
  const file = positionals[0];
  if (file === undefined) throw new UsageError(`dg ${command} needs a .dg file`);
  return file;
}

function theme(value: string | undefined): (typeof THEMES)[number] {
  if (value === undefined) return "auto";
  if (!(THEMES as readonly string[]).includes(value)) throw new UsageError(`--theme must be one of ${THEMES.join(", ")}`);
  return value as (typeof THEMES)[number];
}

function scale(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!(parsed > 0 && parsed <= 6)) throw new UsageError("--scale must be a number between 0 and 6");
  return parsed;
}

function margin(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new UsageError("--margin must be a non-negative number");
  return parsed;
}

function preset(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (findPreset(value) === undefined) throw new UsageError(`unknown preset ${value}; run dg presets`);
  return value;
}

type Produce = { theme: (typeof THEMES)[number]; scale: number | undefined; source: boolean; fonts: boolean; transparent: boolean; margin?: number | undefined };

function marginOverride(options: Produce): Partial<{ top: number; right: number; bottom: number; left: number }> | undefined {
  if (options.margin === undefined) return undefined;
  return { top: options.margin, right: options.margin, bottom: options.margin, left: options.margin };
}

function presetSettings(preset: import("@dg/core").ExportPreset, format: ExportFormat, options: Produce, presetOptions: Parameters<typeof resolvePreset>[2]): import("@dg/core").ExportSettings {
  if (options.transparent && !preset.supportsTransparency) throw new UsageError(`the ${preset.name} preset does not support transparent output`);
  return resolvePreset(preset, format, presetOptions);
}

async function produce(compiled: Compiled, format: (typeof FORMATS)[number], options: Produce, presetId?: string): Promise<{ data: string | Buffer; notes: string[]; warnings: string[] }> {
  if (format === "mermaid") {
    const result = toMermaid(compiled);
    return { data: result.mermaid, notes: result.warnings, warnings: [] };
  }
  if (format === "json") return { data: `${JSON.stringify(compiled.doc, null, 2)}\n`, notes: [], warnings: [] };
  const scene = await layout(compiled);
  const notes = layoutNotes(scene, canTurn(compiled), undefined, layoutDirection(compiled)).map((note) => `layout: ${note}`);
  const payload = options.source ? sourcePayload(compiled) : undefined;
  const colours = paletteOf(compiled.doc.colors);

  let visualFormat: ExportFormat;
  const marginOpts = marginOverride(options);
  const presetOptions = {
    theme: options.theme,
    scale: options.scale,
    ...(options.transparent ? { background: false } : {}),
    ...(marginOpts === undefined ? {} : { margins: marginOpts }),
    source: options.source,
    fonts: options.fonts,
  };

  let settings: import("@dg/core").ExportSettings;

  if (format === "docs") {
    const googleDocs = findPreset("google-docs")!;
    visualFormat = "png";
    settings = presetSettings(googleDocs, visualFormat, options, presetOptions);
  } else {
    const chosenPreset = presetId ? findPreset(presetId) : findPreset("raw");
    if (presetId && chosenPreset === undefined) throw new UsageError(`unknown preset ${presetId}; run dg presets`);
    visualFormat = format as ExportFormat;
    if (presetId !== undefined && !isFormatSupported(chosenPreset!, visualFormat)) {
      throw new UsageError(`${visualFormat} is not supported by the ${chosenPreset!.name} preset; supported: ${chosenPreset!.formats.join(", ")}`);
    }
    settings = presetSettings(chosenPreset!, visualFormat, options, presetOptions);
  }

  const preview = qualityPreview(scene, settings);
  const warnings = preview.warnings;

  if (visualFormat === "svg") {
    return {
      data: toSvg(scene, settings.theme, { embedFonts: options.fonts, palette: colours, background: settings.background, ...(payload === undefined ? {} : { metadata: payload }) }),
      notes,
      warnings,
    };
  }

  const fixedTheme = settings.theme === "dark" ? "dark" : "light";
  if (visualFormat === "pdf") {
    const pageOptions =
      settings.preset.width !== undefined
        ? {
            pageWidth: settings.preset.width,
            pageHeight: settings.preset.height ?? scene.height,
            margins: settings.margins,
            ...(typeof settings.scale === "number" ? { scale: settings.scale } : {}),
            background: settings.background,
          }
        : undefined;
    return { data: await toPdf(scene, fixedTheme, options.source ? compiled.sources : undefined, colours, pageOptions), notes, warnings };
  }

  const rasterScale = preview.scale;
  if (visualFormat === "jpeg") return { data: toJpeg(scene, fixedTheme, rasterScale, colours, settings.background), notes, warnings };
  return { data: toPng(scene, fixedTheme, rasterScale, payload, colours, settings.background), notes, warnings };
}

function write(io: Io, target: string, data: string | Buffer): void {
  if (target === "-") {
    if (typeof data !== "string") throw new UsageError("binary output cannot go to stdout; pass -o file.png");
    io.out(data);
    return;
  }
  if (!existsSync(dirname(target))) throw new UsageError(`folder ${dirname(target)} does not exist`);
  writeFileSync(target, data);
}

async function exportCommand(io: Io, positionals: string[], values: Record<string, string | boolean | undefined>, forced?: (typeof FORMATS)[number]): Promise<number> {
  const file = resolve(io.cwd, needFile(positionals, forced ? "render" : "export"));
  const output = values.output as string | undefined;
  const presetId = preset(values.preset as string | undefined);
  let format = forced ?? (values.format as (typeof FORMATS)[number] | undefined);
  if (forced === "svg" && output !== undefined && output !== "-") format = FORMAT_FOR_EXTENSION[extname(output).toLowerCase()] ?? "svg";
  if (format === undefined && presetId === undefined) throw new UsageError(`dg export needs --format ${FORMATS.join("|")}`);
  if (format === undefined && presetId !== undefined) {
    const chosen = findPreset(presetId)!;
    format = chosen.formats[0] as (typeof FORMATS)[number];
  }
  if (!(FORMATS as readonly string[]).includes(format!)) throw new UsageError(`--format must be one of ${FORMATS.join(", ")}`);
  const compiled = compileFile(file);
  if (!report(io, io.cwd, file, compiled)) return EXIT_PROBLEMS;
  const marginValue = margin(values.margin as string | undefined);
  const result = await produce(compiled, format!, {
    theme: theme(values.theme as string | undefined),
    scale: scale(values.scale as string | undefined),
    source: values.source !== false,
    fonts: values.fonts !== false,
    transparent: values.transparent === true,
    ...(marginValue === undefined ? {} : { margin: marginValue }),
  }, presetId);
  const isDocsOutput = format === "docs" || (presetId === "google-docs" && format === "png");
  const extensionFormat = isDocsOutput ? "docs" : format!;
  const target = output === "-" ? "-" : resolve(io.cwd, output ?? join(dirname(file), `${basename(file, ".dg")}${EXTENSION[extensionFormat]}`));
  write(io, target, result.data);
  for (const note of result.notes) io.err(`note: ${note}\n`);
  for (const warning of result.warnings) io.err(`warning: ${warning}\n`);
  if (target !== "-") io.err(`wrote ${relative(io.cwd, target) || target}\n`);
  return EXIT_OK;
}

function fmtCommand(io: Io, positionals: string[], check: boolean): number {
  let problems = 0;
  for (const file of findDiagrams(positionals, io.cwd)) {
    const compiled = compileFile(file);
    if (!report(io, io.cwd, file, compiled)) {
      problems++;
      continue;
    }
    const current = readFileSync(file, "utf8");
    const formatted = print(compiled.doc);
    if (formatted === current) continue;
    if (check) {
      io.out(`would reformat ${relative(io.cwd, file)}\n`);
      problems++;
    } else {
      writeFileSync(file, formatted);
      io.out(`formatted ${relative(io.cwd, file)}\n`);
    }
  }
  return problems > 0 ? EXIT_PROBLEMS : EXIT_OK;
}

function validateCommand(io: Io, positionals: string[], json: boolean): number {
  const files = findDiagrams(positionals, io.cwd);
  const results = files.map((file) => ({ file: relative(io.cwd, file) || file, compiled: compileFile(file) }));
  if (json) {
    io.out(`${JSON.stringify(results.map(({ file, compiled }) => ({ file, ok: compiled.ok, kind: compiled.doc.kind, diagnostics: compiled.diagnostics })), null, 2)}\n`);
  } else {
    for (const { file, compiled } of results) for (const item of compiled.diagnostics) io.out(`${formatDiagnostic(file, item)}\n`);
    const failed = results.filter((result) => !result.compiled.ok).length;
    io.err(`${files.length} file${files.length === 1 ? "" : "s"} checked, ${failed} with errors\n`);
  }
  return results.every((result) => result.compiled.ok) ? EXIT_OK : EXIT_PROBLEMS;
}

async function checkCommand(io: Io, positionals: string[], writeFix: boolean): Promise<number> {
  let stale = 0;
  let checked = 0;
  for (const file of findDiagrams(positionals, io.cwd)) {
    const svgPath = join(dirname(file), `${basename(file, ".dg")}.svg`);
    if (!existsSync(svgPath)) continue;
    checked++;
    const compiled = compileFile(file);
    if (!report(io, io.cwd, file, compiled)) {
      stale++;
      continue;
    }
    const committed = readFileSync(svgPath, "utf8");
    const embedded = committed.includes('<metadata id="dg-source">');
    const fonts = committed.includes("@font-face");
    const fresh = toSvg(await layout(compiled), "auto", { embedFonts: fonts, palette: paletteOf(compiled.doc.colors), ...(embedded ? { metadata: sourcePayload(compiled) } : {}) });
    if (committed === fresh) continue;
    if (writeFix) {
      writeFileSync(svgPath, fresh);
      io.out(`updated ${relative(io.cwd, svgPath)}\n`);
    } else {
      io.out(`stale ${relative(io.cwd, svgPath)} (run dg check --write or dg render ${relative(io.cwd, file)})\n`);
      stale++;
    }
  }
  io.err(`${checked} rendered diagram${checked === 1 ? "" : "s"} checked\n`);
  return stale > 0 ? EXIT_PROBLEMS : EXIT_OK;
}

const QUALITY_TARGETS = new Set(["docs", "slides", "a4", "letter", "confluence", "notion", "github"]);
const QUALITY_THEMES = new Set(["light", "dark", "both"]);

function qualityTarget(value: string | undefined): QualityTarget | undefined {
  if (value === undefined) return undefined;
  if (!QUALITY_TARGETS.has(value)) throw new UsageError(`--target must be one of ${[...QUALITY_TARGETS].join(", ")}`);
  return value as QualityTarget;
}

function qualityTheme(value: string | undefined): "light" | "dark" | "both" | undefined {
  if (value === undefined) return undefined;
  if (!QUALITY_THEMES.has(value)) throw new UsageError(`--theme must be one of ${[...QUALITY_THEMES].join(", ")}`);
  return value as "light" | "dark" | "both";
}

async function qualityCommand(io: Io, positionals: string[], values: Record<string, string | boolean | undefined>): Promise<number> {
  const file = resolve(io.cwd, needFile(positionals, "quality"));
  const compiled = compileFile(file);
  if (!report(io, io.cwd, file, compiled)) return EXIT_PROBLEMS;
  const scene = await layout(compiled);
  const target = qualityTarget(values.target as string | undefined);
  const theme = qualityTheme(values.theme as string | undefined);
  const options: import("@dg/core").QualityOptions = {
    ...(target ? { target } : {}),
    ...(theme ? { theme } : {}),
  };
  const reportData = qualityReport(scene, compiled.doc.colors, options);
  if (values.json === true) {
    io.out(`${JSON.stringify(reportData, null, 2)}\n`);
  } else {
    io.out(`${reportData.summary.errors} error${reportData.summary.errors === 1 ? "" : "s"}, ${reportData.summary.warnings} warning${reportData.summary.warnings === 1 ? "" : "s"}, ${reportData.summary.info} note${reportData.summary.info === 1 ? "" : "s"} (score ${reportData.score}/100)\n`);
    for (const finding of reportData.findings) {
      const where = finding.bbox ? ` at ${finding.bbox.x},${finding.bbox.y}` : "";
      io.out(`${finding.severity}: [${finding.category}] ${finding.message}${where}\n`);
      io.out(`  suggestion: ${finding.suggestion}\n`);
    }
  }
  return reportData.ok ? EXIT_OK : EXIT_PROBLEMS;
}

const OPTIMIZE_OPTIONS = new Set(["preset", "json"]);

function describePlacement(placement: PlacementQuality): string {
  const errors = `${placement.severeErrors} error${placement.severeErrors === 1 ? "" : "s"}`;
  const warnings = `${placement.warnings} warning${placement.warnings === 1 ? "" : "s"}`;
  const smallest = placement.smallestTextPoints === undefined ? "" : `, smallest text ${placement.smallestTextPoints} pt`;
  return `${errors}, ${warnings}${smallest}`;
}

async function optimizeCommand(io: Io, positionals: string[], values: Record<string, string | boolean | undefined>): Promise<number> {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || OPTIMIZE_OPTIONS.has(key)) continue;
    if (key === "write") throw new UsageError("dg optimize never writes files; it only reports a proposal");
    throw new UsageError(`dg optimize does not take --${key}`);
  }
  if (positionals.length > 1) throw new UsageError("dg optimize takes one .dg file");
  const file = resolve(io.cwd, needFile(positionals, "optimize"));
  if (existsSync(file) && !statSync(file).isFile()) {
    io.err(`dg: ${positionals[0]} is not a .dg file\n`);
    return EXIT_PROBLEMS;
  }
  const destination = findPreset(preset(values.preset as string | undefined) ?? "google-docs")!;
  const compiled = compileFile(file);
  if (!report(io, io.cwd, file, compiled)) return EXIT_PROBLEMS;
  const settings = resolvePreset(destination, destination.formats[0]!);
  let optimization: LayoutOptimizationResult;
  try {
    optimization = await optimizeLayout(compiled, settings);
  } catch (error) {
    if (error instanceof LayoutOptimizationLimitError) {
      io.err(`dg: ${error.message}\n`);
      return EXIT_PROBLEMS;
    }
    throw error;
  }
  if (values.json === true) {
    io.out(`${JSON.stringify({ applied: false, saved: false, optimization }, null, 2)}\n`);
  } else {
    const label = (direction: string | null | undefined): string => direction ?? "current";
    io.out("No files were changed and no export was made. This is a proposal to review.\n");
    io.out(`before (${label(optimization.candidates[0]!.direction)}): ${describePlacement(optimization.before)}\n`);
    io.out(`after (${label(optimization.chosenDirection)}): ${describePlacement(optimization.after)}\n`);
    io.out(optimization.changed ? `recommended direction: ${optimization.chosenDirection} (not applied)\n` : "recommended direction: keep the current layout\n");
    if (!optimization.before.quality.ok) io.out("exit 1: the current source still has errors; this proposal does not change it.\n");
    for (const finding of optimization.after.quality.findings) {
      if (finding.severity === "info") continue;
      io.out(`${finding.severity}: [${finding.category}] ${finding.message}\n`);
    }
    if (optimization.recommendations.length > 0) {
      io.out("recommendations:\n");
      for (const item of optimization.recommendations) io.out(`- ${item}\n`);
    }
  }
  return optimization.before.quality.ok ? EXIT_OK : EXIT_PROBLEMS;
}

const SOURCE_FILE_TOO_LARGE = "this file is larger than 32 MiB; dg only reads embedded sources from files up to 32 MiB";

function checkSourceFile(stats: Stats, name: string): void {
  if (!stats.isFile()) throw new UsageError(`${name} is not a regular file`);
  if (stats.size > EMBEDDED_FILE_MAX_BYTES) throw new SourceError(SOURCE_FILE_TOO_LARGE);
}

// The path is stat'ed before opening so devices and FIFOs are never opened; O_NONBLOCK keeps a
// FIFO swapped in between the two calls from blocking. The read stops at the size seen on the descriptor.
function readSourceFile(file: string, name: string): Buffer {
  checkSourceFile(statSync(file), name);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stats = fstatSync(fd);
    checkSourceFile(stats, name);
    const bytes = Buffer.alloc(stats.size);
    let filled = 0;
    while (filled < bytes.length) {
      const count = readSync(fd, bytes, filled, bytes.length - filled, null);
      if (count === 0) break;
      filled += count;
    }
    return bytes.subarray(0, filled);
  } finally {
    closeSync(fd);
  }
}

function lstatIfExists(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

// Walks from the chosen folder to the target. The folder itself may be a symlink the user chose;
// everything beneath it must be a real folder. The final entry must be a regular file with no other
// hard links (writing through one would change a file outside the folder), or must not exist yet.
function checkTargetPath(folder: string, relativeName: string, name: string): void {
  const parts = relativeName.split(sep);
  let current = folder;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    const stats = lstatIfExists(current);
    if (stats === undefined) return;
    const where = relative(folder, current);
    if (stats.isSymbolicLink()) throw new UsageError(`refusing to write ${name}: ${where} is a symbolic link`);
    const isLast = index === parts.length - 1;
    if (!isLast) {
      if (!stats.isDirectory()) throw new UsageError(`refusing to write ${name}: ${where} already exists as a file`);
      continue;
    }
    if (stats.isDirectory()) throw new UsageError(`refusing to write ${name}: ${where} already exists as a folder`);
    if (!stats.isFile()) throw new UsageError(`refusing to write ${name}: ${where} is not a regular file (a pipe or device cannot be replaced)`);
    if (stats.nlink > 1) throw new UsageError(`refusing to write ${name}: ${where} is hard-linked to another file, and writing it would change that file too`);
  }
}

// Names that differ only by case or Unicode form are the same entry on default macOS and Windows volumes.
// They are refused rather than renamed or silently overwritten, even where Linux could keep them apart.
function portableKey(path: string): string {
  return path.normalize("NFD").toUpperCase().toLowerCase();
}

function statFolder(folder: string, output: string): Stats | undefined {
  try {
    return statSync(folder);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return undefined;
    if (code === "ENOTDIR") throw new UsageError(`${output} is not a folder; part of its path is a file`);
    throw error;
  }
}

// Every target is checked before anything is written, so one unsafe entry cannot leave earlier files behind.
function planSourceExtraction(folder: string, output: string, files: Record<string, string>): { target: string; text: string }[] {
  const existing = statFolder(folder, output);
  if (existing !== undefined && !existing.isDirectory()) throw new UsageError(`${output} is not a folder`);
  const plan: { target: string; text: string }[] = [];
  const planned = new Map<string, string>();
  const folders = new Map<string, { path: string; name: string }>();
  for (const [name, text] of Object.entries(files)) {
    if (name.includes("\0")) throw new UsageError("refusing to write a file name containing a NUL byte");
    const relativeName = normalize(name);
    if (name === "" || isAbsolute(name) || relativeName === "." || relativeName === ".." || relativeName.startsWith(`..${sep}`)) {
      throw new UsageError(`refusing to write ${name} outside ${output}`);
    }
    const parts = relativeName.split(sep);
    const key = parts.map(portableKey).join(sep);
    const other = planned.get(key);
    if (other !== undefined) throw new UsageError(`refusing to write ${name}: portable path collision with ${other} (names that differ only by case or Unicode form are the same file on macOS and Windows)`);
    const claimedFolder = folders.get(key);
    if (claimedFolder !== undefined) throw new UsageError(`refusing to write ${name}: portable path collision with ${claimedFolder.name}, which needs a folder at ${claimedFolder.path}`);
    for (let depth = 1; depth < parts.length; depth++) {
      const parent = parts.slice(0, depth).join(sep);
      const parentKey = parts.slice(0, depth).map(portableKey).join(sep);
      const parentFile = planned.get(parentKey);
      if (parentFile !== undefined) throw new UsageError(`refusing to write ${name}: portable path collision with ${parentFile}, which needs ${parent} to be a file`);
      const claimed = folders.get(parentKey);
      if (claimed !== undefined && claimed.path !== parent) throw new UsageError(`refusing to write ${name}: portable path collision with ${claimed.name}, which needs the folder ${claimed.path}`);
      if (claimed === undefined) folders.set(parentKey, { path: parent, name });
    }
    checkTargetPath(folder, relativeName, name);
    planned.set(key, name);
    plan.push({ target: join(folder, relativeName), text });
  }
  return plan;
}

function sourceCommand(io: Io, positionals: string[], output: string | undefined): number {
  const file = resolve(io.cwd, needFile(positionals, "source"));
  if (!existsSync(file)) throw new UsageError(`no such file: ${positionals[0]}`);
  const embedded = readEmbeddedSource(readSourceFile(file, positionals[0]!));
  if (output === undefined || output === "-") {
    io.out(embedded.files[embedded.entry]!);
    const others = Object.keys(embedded.files).filter((name) => name !== embedded.entry);
    if (others.length > 0) io.err(`note: it also uses ${others.join(", ")}; pass -o <folder> to write every file\n`);
    return EXIT_OK;
  }
  const plan = planSourceExtraction(resolve(io.cwd, output), output, embedded.files);
  for (const item of plan) {
    mkdirSync(dirname(item.target), { recursive: true });
    writeFileSync(item.target, item.text);
    io.err(`wrote ${relative(io.cwd, item.target)}\n`);
  }
  return EXIT_OK;
}

function importFormat(value: string | undefined, source: string): ImportFormat | undefined {
  if (value !== undefined) {
    if (!(IMPORT_FORMATS as readonly string[]).includes(value)) throw new UsageError(`dg import --format must be one of ${IMPORT_FORMATS.join(", ")}`);
    return value as ImportFormat;
  }
  return source === "-" ? undefined : formatForFile(source);
}

function importCommand(io: Io, positionals: string[], output: string | undefined, format: string | undefined): number {
  const source = needFile(positionals, "import");
  const text = source === "-" ? io.stdin() : readFileSync(resolve(io.cwd, source), "utf8");
  const result = importDiagram(text, importFormat(format, source));
  for (const warning of result.warnings) io.err(`note: ${warning}\n`);
  const target = output ?? (source === "-" ? "-" : resolve(io.cwd, source.replace(/\.(mmd|mermaid|md|puml|plantuml|pu|iuml|wsd|drawio|dio|xml|d2)$/i, "") + ".dg"));
  write(io, target === "-" ? "-" : resolve(io.cwd, target), result.source);
  if (target !== "-") io.err(`wrote ${relative(io.cwd, resolve(io.cwd, target))}\n`);
  return result.diagnostics.some((item) => item.severity === "error") ? EXIT_PROBLEMS : EXIT_OK;
}

export async function run(argv: readonly string[], io: Io): Promise<number> {
  const [command, ...rest] = argv;
  try {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      allowNegative: true,
      options: {
        output: { type: "string", short: "o" },
        format: { type: "string", short: "f" },
        theme: { type: "string" },
        scale: { type: "string" },
        preset: { type: "string" },
        transparent: { type: "boolean" },
        margin: { type: "string" },
        check: { type: "boolean" },
        json: { type: "boolean" },
        write: { type: "boolean" },
        source: { type: "boolean" },
        fonts: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (command === undefined || command === "help" || values.help) {
      io.out(USAGE);
      return command === undefined ? EXIT_USAGE : EXIT_OK;
    }
    switch (command) {
      case "render":
        return await exportCommand(io, positionals, values, "svg");
      case "export":
        return await exportCommand(io, positionals, values);
      case "fmt":
        return fmtCommand(io, positionals, values.check === true);
      case "validate":
        return validateCommand(io, positionals, values.json === true);
      case "check":
        return await checkCommand(io, positionals, values.write === true);
      case "quality":
        return await qualityCommand(io, positionals, values);
      case "optimize":
        return await optimizeCommand(io, positionals, values);
      case "import":
        return importCommand(io, positionals, values.output, values.format);
      case "source":
        return sourceCommand(io, positionals, values.output);
      case "kinds":
        for (const kind of listKinds()) io.out(`${kind.kind.padEnd(13)} ${kind.name}: ${kind.summary}\n`);
        return EXIT_OK;
      case "icons": {
        const icons = listIcons(positionals.join(" "));
        for (const icon of icons) io.out(`${icon.name.padEnd(24)} ${icon.title}\n`);
        if (icons.length === 0) io.err("no icons match; run dg icons to see all\n");
        return icons.length === 0 ? EXIT_PROBLEMS : EXIT_OK;
      }
      case "reference": {
        const kind = positionals[0];
        if (kind !== undefined && !(kind in KINDS)) throw new UsageError(`unknown kind ${kind}; run dg kinds`);
        io.out(kind === undefined ? buildReference() : `${kindReference(KINDS[kind as DiagramKind])}\n`);
        return EXIT_OK;
      }
      case "presets": {
        for (const entry of listPresets()) {
          const formats = entry.formats.join(", ");
          io.out(`${entry.id.padEnd(24)} ${entry.name} (${entry.destination}) — ${formats}\n`);
        }
        return EXIT_OK;
      }
      default:
        throw new UsageError(`unknown command ${command}`);
    }
  } catch (error) {
    if (error instanceof UsageError || (error instanceof TypeError && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS"))) {
      io.err(`dg: ${error.message}\n\n${USAGE}`);
      return EXIT_USAGE;
    }
    if (error instanceof InputError || error instanceof ModelError || error instanceof MermaidError || error instanceof ImportError || error instanceof SourceError) {
      io.err(`dg: ${error.message}\n`);
      return EXIT_PROBLEMS;
    }
    throw error;
  }
}
