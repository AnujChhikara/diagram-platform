import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  InputError,
  ModelError,
  SourceError,
  buildReference,
  compile,
  docsScale,
  kindReference,
  layout,
  listIcons,
  listKinds,
  paletteOf,
  canTurn,
  layoutNotes,
  readEmbeddedSource,
  readWorkspace,
  sourcePayload,
  toJpeg,
  toMermaid,
  toPdf,
  toPng,
  toSvg,
  type Compiled,
} from "@dg/core";
import { formatDiagnostic, print } from "@dg/dsl";
import { MermaidError } from "@dg/mermaid";
import { IMPORT_FORMATS, ImportError, formatForFile, importDiagram, type ImportFormat } from "@dg/importers";
import { KINDS, type DiagramKind } from "@dg/model";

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
  dg render <file.dg> [-o out.svg|.png|.jpg|.pdf] [--theme auto|light|dark] [--scale 2] [--no-source] [--no-fonts]
  dg export <file.dg> --format svg|png|jpeg|pdf|docs|mermaid|json [-o out|-] [--theme ...] [--scale ...] [--no-source] [--no-fonts]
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

function scale(value: string | undefined): number {
  if (value === undefined) return 2;
  const parsed = Number(value);
  if (!(parsed > 0 && parsed <= 6)) throw new UsageError("--scale must be a number between 0 and 6");
  return parsed;
}

type Produce = { theme: (typeof THEMES)[number]; scale: number; source: boolean; fonts: boolean };

async function produce(compiled: Compiled, format: (typeof FORMATS)[number], options: Produce): Promise<{ data: string | Buffer; notes: string[] }> {
  if (format === "mermaid") {
    const result = toMermaid(compiled);
    return { data: result.mermaid, notes: result.warnings };
  }
  if (format === "json") return { data: `${JSON.stringify(compiled.doc, null, 2)}\n`, notes: [] };
  const scene = await layout(compiled);
  const notes = layoutNotes(scene, canTurn(compiled)).map((note) => `layout: ${note}`);
  const payload = options.source ? sourcePayload(compiled) : undefined;
  const colours = paletteOf(compiled.doc.colors);
  if (format === "svg") return { data: toSvg(scene, options.theme, { embedFonts: options.fonts, palette: colours, ...(payload === undefined ? {} : { metadata: payload }) }), notes };
  const fixedTheme = options.theme === "dark" ? "dark" : "light";
  if (format === "pdf") return { data: await toPdf(scene, fixedTheme, options.source ? compiled.sources : undefined, colours), notes };
  if (format === "jpeg") return { data: toJpeg(scene, fixedTheme, options.scale, colours), notes };
  const ratio = format === "docs" ? docsScale(scene.width, scene.height) : options.scale;
  return { data: toPng(scene, fixedTheme, ratio, payload, colours), notes };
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
  let format = forced ?? (values.format as (typeof FORMATS)[number] | undefined);
  if (forced === "svg" && output !== undefined && output !== "-") format = FORMAT_FOR_EXTENSION[extname(output).toLowerCase()] ?? "svg";
  if (format === undefined) throw new UsageError(`dg export needs --format ${FORMATS.join("|")}`);
  if (!(FORMATS as readonly string[]).includes(format)) throw new UsageError(`--format must be one of ${FORMATS.join(", ")}`);
  const compiled = compileFile(file);
  if (!report(io, io.cwd, file, compiled)) return EXIT_PROBLEMS;
  const result = await produce(compiled, format, { theme: theme(values.theme as string | undefined), scale: scale(values.scale as string | undefined), source: values.source !== false, fonts: values.fonts !== false });
  const target = output === "-" ? "-" : resolve(io.cwd, output ?? join(dirname(file), `${basename(file, ".dg")}${EXTENSION[format]}`));
  write(io, target, result.data);
  for (const note of result.notes) io.err(`note: ${note}\n`);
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

function sourceCommand(io: Io, positionals: string[], output: string | undefined): number {
  const file = resolve(io.cwd, needFile(positionals, "source"));
  if (!existsSync(file)) throw new UsageError(`no such file: ${positionals[0]}`);
  const embedded = readEmbeddedSource(readFileSync(file));
  if (output === undefined || output === "-") {
    io.out(embedded.files[embedded.entry]!);
    const others = Object.keys(embedded.files).filter((name) => name !== embedded.entry);
    if (others.length > 0) io.err(`note: it also uses ${others.join(", ")}; pass -o <folder> to write every file\n`);
    return EXIT_OK;
  }
  const folder = resolve(io.cwd, output);
  for (const [name, text] of Object.entries(embedded.files)) {
    const target = resolve(folder, name);
    if (relative(folder, target).startsWith("..")) throw new UsageError(`refusing to write ${name} outside ${output}`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
    io.err(`wrote ${relative(io.cwd, target)}\n`);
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
