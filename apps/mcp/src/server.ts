import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { EditError, InputError, LayoutOptimizationLimitError, ModelError, buildReference, readWorkspace, type DiagramInput, compile, docsScale, editSource, canTurn, layoutDirection, findPreset, kindReference, layout, layoutNotes, listIcons, listKinds, listPresets, optimizeLayout, paletteOf, qualityReport, resolvePreset, sourcePayload, toJpeg, toMermaid, toPdf, toPng, toSvg, type Compiled } from "@dg/core";
import { ChartSeries, DIAGRAM_KINDS, KINDS } from "@dg/model";
import type { Scene } from "@dg/layout";
import { MermaidError, SUPPORTED_MERMAID, importMermaid } from "@dg/mermaid";
import { IMPORT_FORMATS, ImportError, importDiagram } from "@dg/importers";
import { print } from "@dg/dsl";

export const SERVER_NAME = "dg";
export const SERVER_VERSION = "0.1.0";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const EXAMPLES_DIR = resolve(ROOT, "examples");
const PREVIEW_SCALE = 1.5;
const MAX_EXPORT_SCALE = 6;

const INSTRUCTIONS = [
  `dg draws diagrams from short text. Kinds: ${DIAGRAM_KINDS.join(", ")}.`,
  "Call list_kinds to choose a kind, then language_reference (with that kind, or without one for everything) before writing.",
  "You can send a diagram as text (source), as a JSON model (model), or as a file (path).",
  "Always validate after writing or editing, and apply each error's fix before trying again.",
  "Render as png to look at the result. Use edit for small changes instead of rewriting the whole text.",
].join(" ");

function notesText(scene: Scene, turnable: boolean, direction?: "down" | "up" | "right" | "left"): string {
  const notes = layoutNotes(scene, turnable, undefined, direction);
  return notes.length === 0 ? "\nLayout: no problems found." : `\nLayout notes:\n${notes.map((note) => `- ${note}`).join("\n")}`;
}

function positions(scene: Scene): string {
  if (!scene.handles?.length) return "";
  const lines = scene.handles.map((handle) => `${handle.id} ${Math.round(handle.x)} ${Math.round(handle.y)} (${Math.round(handle.width)}×${Math.round(handle.height)}${handle.pinned ? ", pinned" : ""})`);
  return `\nNode positions, top-left in layout units (use with the pin edit):\n${lines.join("\n")}`;
}

const sourceShape = {
  source: z.string().max(256 * 1024).optional().describe("The diagram text. Pass exactly one of source, model or path."),
  model: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("The diagram as a JSON model: {kind, title?, nodes: [{id, type, label?, parent?, attrs: {}, fields?}], edges: [{id, from, to, style, label?}], steps?, meta?, chart?: {type, categories?, series: [{id, label?, values?, points?}]} }"),
  path: z.string().max(4096).optional().describe("Path to a .dg file on disk. Used files are read from the same folder."),
  files: z
    .record(z.string(), z.string().max(256 * 1024))
    .optional()
    .describe('Other .dg files the diagram uses, keyed by relative path, e.g. {"system.dg": "model ..."}'),
};

const operationSchema = z.discriminatedUnion("op", [
  z.object({op:z.literal("set_series"),series:ChartSeries}).describe("Replace or add chart data by stable series ID; other series/comments are preserved"),
  z.object({
    op: z.literal("add_node"),
    id: z.string(),
    type: z.string().describe("Node type allowed in this kind, e.g. service, step, table, class, topic, task"),
    label: z.string().optional(),
    parent: z.string().optional().describe("Group, section or parent topic id"),
    attrs: z.record(z.string(), z.string()).optional().describe("e.g. {duration: \"3d\", after: \"a,b\"} for gantt tasks"),
  }),
  z.object({ op: z.literal("remove"), id: z.string() }),
  z.object({ op: z.literal("rename"), id: z.string(), to: z.string() }),
  z.object({ op: z.literal("set_label"), id: z.string(), label: z.string() }),
  z.object({ op: z.literal("set_attr"), id: z.string(), key: z.string(), value: z.string().optional().describe("Omit to remove the attribute") }),
  z.object({
    op: z.literal("connect"),
    from: z.string(),
    to: z.string(),
    arrow: z.string().optional().describe("->, ->>, -->, -x; er: ||--o{ etc.; class: --|>, ..|>, *--, o--, -->"),
    label: z.string().optional(),
  }),
  z.object({ op: z.literal("disconnect"), from: z.string(), to: z.string() }),
  z.object({ op: z.literal("add_field"), id: z.string(), field: z.string().describe('Table column like "email text uk" or class member like "+pay(): Receipt"') }),
  z.object({ op: z.literal("remove_field"), id: z.string(), name: z.string() }),
  z.object({ op: z.literal("pin"), id: z.string(), x: z.number(), y: z.number() }).describe("Fix a node's top-left corner (or a group's) at x, y in layout units; graph kinds only. render returns each node's current position"),
  z.object({ op: z.literal("unpin"), id: z.string().optional().describe("Omit to remove every pin") }),
  z.object({ op: z.literal("set_direction"), direction: z.enum(["right", "down"]).describe("Flow direction for layered kinds; other kinds refuse it") }),
]);

function text(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

function failure(message: string, detail?: unknown): CallToolResult {
  const body = detail === undefined ? message : `${message}\n${JSON.stringify(detail, null, 2)}`;
  return { isError: true, content: [{ type: "text", text: body }] };
}

function outline(compiled: Compiled) {
  return {
    ok: compiled.ok,
    kind: compiled.doc.kind,
    title: compiled.doc.title,
    diagnostics: compiled.diagnostics,
    nodes: compiled.doc.nodes.filter((node) => !node.implicit).map((node) => ({ id: node.id, type: node.type, label: node.label, parent: node.parent })),
    connections: compiled.doc.edges.length + (compiled.doc.steps?.length ?? 0),
  };
}

function compileInput(input: DiagramInput): { compiled: Compiled; diskPath?: string } {
  const workspace = readWorkspace(input);
  const compiled = compile(workspace.files, workspace.entry);
  return workspace.diskPath === undefined ? { compiled } : { compiled, diskPath: workspace.diskPath };
}

async function guarded(run: () => Promise<CallToolResult> | CallToolResult): Promise<CallToolResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof InputError || error instanceof EditError || error instanceof ModelError || error instanceof MermaidError || error instanceof ImportError || error instanceof LayoutOptimizationLimitError) return failure(error.message);
    throw error;
  }
}

export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "language_reference",
    {
      title: "Language reference",
      description:
        "How to write dg diagrams. With kind, only that kind's syntax and an example (a few hundred tokens); without, every kind, arrow and error code (use a kind to keep the reference short).",
      inputSchema: { kind: z.enum(DIAGRAM_KINDS).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ kind }) => text(kind === undefined ? buildReference() : kindReference(KINDS[kind])),
  );

  server.registerTool(
    "list_kinds",
    {
      title: "List diagram kinds",
      description: "Every kind dg can draw, with what it is for, its node types and a short example. Use it to pick the right kind.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => text(listKinds()),
  );

  server.registerTool(
    "list_icons",
    {
      title: "List icons",
      description: "Cloud and technology icons for icon=<name> on nodes (AWS, Google Cloud, Azure, Kubernetes, databases, queues and more). Filter with a query such as \"aws queue\" or \"postgres\".",
      inputSchema: { query: z.string().max(200).optional().describe("Words that must all appear in the name, title, provider or category") },
      annotations: { readOnlyHint: true },
    },
    async ({ query }) => text(listIcons(query)),
  );

  server.registerTool(
    "list_examples",
    {
      title: "List examples",
      description: "Names and kinds of the example diagrams. Fetch one with get_example to copy its style.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () =>
      text(
        readdirSync(EXAMPLES_DIR)
          .filter((name) => name.endsWith(".dg"))
          .sort()
          .map((name) => {
            const header = readFileSync(resolve(EXAMPLES_DIR, name), "utf8").split("\n")[0] ?? "";
            return { name, header };
          }),
      ),
  );

  server.registerTool(
    "get_example",
    {
      title: "Get example",
      description: "The source of one example diagram.",
      inputSchema: { name: z.string().describe("A name from list_examples, e.g. place-order.dg") },
      annotations: { readOnlyHint: true },
    },
    async ({ name }) =>
      guarded(() => {
        const path = resolve(EXAMPLES_DIR, name);
        if (dirname(path) !== EXAMPLES_DIR || !existsSync(path)) throw new InputError(`no example named ${name}`);
        return text(readFileSync(path, "utf8"));
      }),
  );

  server.registerTool(
    "validate",
    {
      title: "Validate a diagram",
      description:
        "Parse a diagram and return every error with its code, line, column and fix, plus an outline of its nodes. Fix all errors (apply each fix) and validate again before rendering. include_model returns the full JSON model too.",
      inputSchema: { ...sourceShape, include_model: z.boolean().default(false) },
      annotations: { readOnlyHint: true },
    },
    async ({ include_model, ...input }) =>
      guarded(() => {
        const { compiled } = compileInput(input);
        return text(include_model ? { ...outline(compiled), model: compiled.doc, source: print(compiled.doc) } : outline(compiled));
      }),
  );

  server.registerTool(
    "format",
    {
      title: "Format a diagram",
      description: "Return the diagram in canonical form. Fails with the errors if it does not parse.",
      inputSchema: sourceShape,
      annotations: { readOnlyHint: true },
    },
    async (input) =>
      guarded(() => {
        const { compiled } = compileInput(input);
        if (!compiled.ok) return failure("fix these errors first", compiled.diagnostics);
        return text(print(compiled.doc));
      }),
  );

  server.registerTool(
    "render",
    {
      title: "Render a diagram",
      description: "Draw the diagram so you can look at it. PNG comes back as an image; SVG comes back as markup.",
      inputSchema: {
        ...sourceShape,
        format: z.enum(["png", "svg"]).default("png"),
        theme: z.enum(["light", "dark", "auto"]).default("light").describe("auto (SVG only) follows the reader's light or dark setting"),
        scale: z.number().min(0.5).max(3).default(PREVIEW_SCALE).describe("PNG pixel ratio"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ format, theme, scale, ...input }) =>
      guarded(async () => {
        const { compiled } = compileInput(input);
        if (!compiled.ok) return failure("the diagram has errors; validate and fix them first", compiled.diagnostics);
        const scene = await layout(compiled);
        if (format === "svg") return text(toSvg(scene, theme, { palette: paletteOf(compiled.doc.colors) }));
        const png = toPng(scene, theme === "dark" ? "dark" : "light", scale, undefined, paletteOf(compiled.doc.colors));
        return {
          content: [
            { type: "image", data: png.toString("base64"), mimeType: "image/png" },
            { type: "text", text: `${compiled.doc.kind} diagram, ${scene.width} × ${scene.height} at ${scale}×${notesText(scene, canTurn(compiled), layoutDirection(compiled))}${positions(scene)}` },
          ],
        };
      }),
  );

  server.registerTool(
    "quality",
    {
      title: "Quality report",
      description: "Check a rendered diagram for collisions, clipped labels, crossings, whitespace, density, font size at a target width, contrast, aspect ratio and page fitting. Returns a structured report with severity, location and suggestions.",
      inputSchema: {
        ...sourceShape,
        target: z.enum(["docs", "slides", "a4", "letter", "confluence", "notion", "github"]).default("docs"),
        theme: z.enum(["light", "dark", "both"]).default("both"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ target, theme, ...input }) =>
      guarded(async () => {
        const { compiled } = compileInput(input);
        if (!compiled.ok) return failure("the diagram has errors; validate and fix them first", compiled.diagnostics);
        const scene = await layout(compiled);
        const report = qualityReport(scene, compiled.doc.colors, { target, theme });
        if (!report.ok) return failure("quality report contains errors", report);
        return text(report);
      }),
  );

  server.registerTool(
    "optimize_layout",
    {
      title: "Optimize layout (proposal)",
      description:
        "Read-only: measure the diagram at a destination preset's exact content size, compare its current layout with the other layered direction (right or down) and return before/after quality, the recommended direction and remaining recommendations. Nothing is written and nothing is exported; applied is always false. Check before.quality.ok for the current source. Pins and ranks suppress alternatives; specialized kinds get advice only.",
      inputSchema: {
        ...sourceShape,
        preset: z.string().max(64).default("google-docs").describe(`Destination preset id. One of: ${listPresets().map((entry) => entry.id).join(", ")}`),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false },
    },
    async ({ preset, ...input }) =>
      guarded(async () => {
        const destination = findPreset(preset);
        if (destination === undefined) return failure(`unknown preset ${preset}; use one of ${listPresets().map((entry) => entry.id).join(", ")}`);
        const { compiled } = compileInput(input);
        if (!compiled.ok) return failure("the diagram has errors; validate and fix them first", compiled.diagnostics);
        const optimization = await optimizeLayout(compiled, resolvePreset(destination, destination.formats[0]!));
        return text({ applied: false, saved: false, optimization });
      }),
  );

  server.registerTool(
    "edit",
    {
      title: "Edit a diagram",
      description:
        "Apply small operations (add_node, remove, rename, set_label, set_attr, connect, disconnect, add_field, remove_field, set_series, pin, unpin, set_direction) and get the new canonical text back with its validation. With path and write=true the file is updated in place.",
      inputSchema: {
        ...sourceShape,
        operations: z.array(operationSchema).min(1).max(100),
        write: z.boolean().default(false).describe("Write the result back to path"),
      },
    },
    async ({ operations, write, ...input }) =>
      guarded(() => {
        const workspace = readWorkspace(input);
        const updated = editSource(workspace.files[workspace.entry]!, operations);
        const compiled = compile({ ...workspace.files, [workspace.entry]: updated }, workspace.entry);
        if (write) {
          if (workspace.diskPath === undefined) throw new InputError("write needs path");
          if (!compiled.ok) return failure("not written: the edited diagram has errors", { source: updated, diagnostics: compiled.diagnostics });
          writeFileSync(workspace.diskPath, updated);
        }
        return text({ source: updated, ...outline(compiled), written: write ? workspace.diskPath : undefined });
      }),
  );

  server.registerTool(
    "import_mermaid",
    {
      title: "Import Mermaid",
      description: `Convert Mermaid (${SUPPORTED_MERMAID.join(", ")}) into dg text. Returns the source, anything that could not be carried over, and its validation. With output, the .dg file is written.`,
      inputSchema: {
        mermaid: z.string().max(256 * 1024).describe("Mermaid text; a ```mermaid fence is fine"),
        output: z.string().max(4096).optional().describe("Optional .dg file to write"),
      },
    },
    async ({ mermaid, output }) =>
      guarded(() => {
        const result = importMermaid(mermaid);
        let written: string | undefined;
        if (output !== undefined) {
          written = resolve(process.cwd(), output);
          if (!existsSync(dirname(written))) throw new InputError(`folder ${dirname(written)} does not exist`);
          writeFileSync(written, result.source);
        }
        return text({ ...result, written });
      }),
  );

  server.registerTool(
    "import_diagram",
    {
      title: "Import a diagram",
      description:
        "Convert Mermaid, PlantUML (sequence, activity, class, state, component, use case, deployment, mind map), draw.io (.drawio XML, compressed or not; positions become @layout pins) or D2 into dg text. The format is detected when omitted. Returns the source, the kind, anything that could not be carried over, and its validation. With output, the .dg file is written.",
      inputSchema: {
        text: z.string().max(2 * 1024 * 1024).describe("The diagram in its original format"),
        format: z.enum(IMPORT_FORMATS).optional().describe("Leave out to detect it from the text"),
        output: z.string().max(4096).optional().describe("Optional .dg file to write"),
      },
    },
    async ({ text: input, format, output }) =>
      guarded(() => {
        const result = importDiagram(input, format);
        let written: string | undefined;
        if (output !== undefined) {
          written = resolve(process.cwd(), output);
          if (!existsSync(dirname(written))) throw new InputError(`folder ${dirname(written)} does not exist`);
          writeFileSync(written, result.source);
        }
        return text({ ...result, written });
      }),
  );

  server.registerTool(
    "export",
    {
      title: "Export a diagram",
      description:
        "Write the diagram to a file. svg follows the reader's theme (for GitHub and GitLab); png and jpeg at a given scale; pdf is a vector page with the fonts embedded; docs is a PNG sized for a Google Docs page (1,872 px wide, under 25 megapixels); mermaid is a Mermaid block (with notes on anything Mermaid cannot show); json is the typed model. Use output \"-\" with mermaid or json to get the text back instead of a file. SVG and PNG files carry the diagram's source and PDFs attach the .dg files, so the text can be recovered later (dg source); set include_source false to leave it out.",
      inputSchema: {
        ...sourceShape,
        output: z.string().max(4096).describe('File to write, e.g. docs/diagrams/place-order.svg, or "-" to return mermaid or json text'),
        format: z.enum(["svg", "png", "jpeg", "pdf", "docs", "mermaid", "json"]).optional().describe("Defaults from the output extension"),
        theme: z.enum(["light", "dark", "auto"]).default("auto").describe("auto applies to SVG; PNG, JPEG and PDF use light unless dark"),
        scale: z.number().min(0.5).max(MAX_EXPORT_SCALE).default(2),
        include_source: z.boolean().default(true).describe("Embed the diagram text in SVG and PNG, and attach it to PDF"),
        include_fonts: z.boolean().default(true).describe("Embed the subset of Inter an SVG uses so it looks the same everywhere"),
      },
      annotations: { destructiveHint: false },
    },
    async ({ output, format, theme, scale, include_source, include_fonts, ...input }) =>
      guarded(async () => {
        const { compiled } = compileInput(input);
        if (!compiled.ok) return failure("the diagram has errors; validate and fix them first", compiled.diagnostics);
        const extension = extname(output).toLowerCase();
        const byExtension: Record<string, "svg" | "mermaid" | "json" | "jpeg" | "pdf"> = { ".svg": "svg", ".mmd": "mermaid", ".md": "mermaid", ".json": "json", ".jpg": "jpeg", ".jpeg": "jpeg", ".pdf": "pdf" };
        const chosen = format ?? byExtension[extension] ?? "png";
        if (chosen === "mermaid" || chosen === "json") {
          const body = chosen === "mermaid" ? toMermaid(compiled) : { mermaid: `${JSON.stringify(compiled.doc, null, 2)}\n`, warnings: [] };
          if (output === "-") return text({ format: chosen, text: body.mermaid, notes: body.warnings });
          const destination = resolve(process.cwd(), output);
          if (!existsSync(dirname(destination))) throw new InputError(`folder ${dirname(destination)} does not exist`);
          writeFileSync(destination, body.mermaid);
          return text({ written: destination, format: chosen, notes: body.warnings });
        }
        if (output === "-") throw new InputError('only mermaid and json can be returned as text; give a file path for svg, png, jpeg and pdf');
        const target = resolve(process.cwd(), output);
        if (!existsSync(dirname(target)) || !statSync(dirname(target)).isDirectory()) throw new InputError(`folder ${dirname(target)} does not exist`);
        const scene = await layout(compiled);
        const payload = include_source ? sourcePayload(compiled) : undefined;
        const fixedTheme = theme === "dark" ? "dark" : "light";
        const colours = paletteOf(compiled.doc.colors);
        if (chosen === "svg") writeFileSync(target, toSvg(scene, theme, { embedFonts: include_fonts, palette: colours, ...(payload === undefined ? {} : { metadata: payload }) }));
        else if (chosen === "pdf") writeFileSync(target, await toPdf(scene, fixedTheme, include_source ? compiled.sources : undefined, colours));
        else if (chosen === "jpeg") writeFileSync(target, toJpeg(scene, fixedTheme, scale, colours));
        else writeFileSync(target, toPng(scene, fixedTheme, chosen === "docs" ? docsScale(scene.width, scene.height) : scale, payload, colours));
        return text({ written: target, format: chosen, width: scene.width, height: scene.height });
      }),
  );

  return server;
}
