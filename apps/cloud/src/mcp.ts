import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { ChartSeries, DIAGRAM_KINDS, KINDS, RECORD_NODE_TYPES } from "@dg/model";
import { EditError, buildReference, canTurn, compile, editSource, kindReference, layout, layoutNotes, listIcons, listKinds, type Compiled, type EditOperation } from "@dg/core/portable";
import {
  MAX_SOURCE_BYTES,
  RevisionConflictError,
  access,
  createDiagram,
  deleteDiagram,
  findByName,
  listDiagrams,
  listVersions,
  readName,
  readSource,
  readVersion,
  saveDiagram,
  semanticDiff,
  sourceRevision,
  setShare,
  readCurrent,
  spaceFiles,
  type DiagramRow,
} from "./diagrams.ts";
import { renderRaster } from "./engine.ts";
import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";
import { personalSpace, requireRole } from "./spaces.ts";
import { listTeams } from "./teams.ts";

const SERVER_NAME = "dg-cloud";
const SERVER_VERSION = "0.1.0";
const DRAFT_NAME = "draft.dg";
const PREVIEW_SCALE = 1.5;

const INSTRUCTIONS = `dg draws diagrams from a small text language, and this server works with the diagrams saved in the signed-in user's dg account: a personal workspace and any team workspaces (list_workspaces; pass workspace to choose one, personal by default).
Workflow: call list_kinds, then language_reference for the chosen kind. Write the text, check it with validate_diagram (apply each error's fix), look at it with render_diagram, preview changes with preview_changes, then save it with write_diagram. For small targeted changes to an existing diagram, use edit_diagram with structured operations; call get_capabilities first to learn per-kind restrictions.
Use list_diagrams and read_diagram before changing an existing diagram, and keep the user's other content intact.
Saving never stores a diagram with errors. Updating an existing diagram requires the revision from read_diagram (pass it as revision); a missing or stale revision returns a 409 conflict with a semantic diff so you can retry. Every successful save is its own version, so the user can undo it from the editor's History panel. Diagrams can use other files in the account with "use ./name.dg".`;

const nameSchema = z.string().max(80).describe("File name in the account, like order-flow.dg");
const sourceSchema = z.string().max(MAX_SOURCE_BYTES).describe("The diagram text in the dg language");

function text(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

function failure(message: string, detail?: unknown): CallToolResult {
  return { isError: true, content: [{ type: "text", text: detail === undefined ? message : `${message}\n${JSON.stringify(detail, null, 2)}` }] };
}

async function guarded(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError) {
      const detail: Record<string, unknown> = { status: error.status, ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}) };
      if (error instanceof RevisionConflictError) {
        detail.code = error.code;
        detail.currentRevision = error.currentRevision;
        detail.currentVersion = error.currentVersion;
        detail.diff = error.diff;
      }
      return failure(error.message, detail);
    }
    throw error;
  }
}

function editorUrl(env: Env, name: string, space?: string): string {
  return `${env.APP_URL}/editor?file=${encodeURIComponent(name)}${space ? `&space=${encodeURIComponent(space)}` : ""}`;
}

const PERSONAL = "personal";
const workspaceSchema = z.string().max(80).optional().describe('Team name from list_workspaces; leave out for the personal workspace');

async function resolveSpace(env: Env, user: User, workspace: string | undefined): Promise<string> {
  if (workspace === undefined || workspace.trim() === "" || workspace.toLowerCase() === PERSONAL) return personalSpace(user);
  const wanted = workspace.trim().toLowerCase();
  const teams = await listTeams(env, user);
  const team = teams.find((item) => item.name.toLowerCase() === wanted || item.id === workspace.trim());
  if (!team) throw new HttpError(404, `there is no workspace called ${workspace}; list_workspaces shows yours`);
  return team.space;
}

async function existing(env: Env, space: string, name: string): Promise<DiagramRow> {
  const row = await findByName(env, space, readName(name));
  if (!row) throw new HttpError(404, `there is no ${name} in this workspace; list_diagrams shows what exists`);
  return row;
}

async function check(env: Env, space: string, name: string, source: string): Promise<{ compiled: Compiled; notes: string[] }> {
  const files = { ...(await spaceFiles(env, space)), [name]: source };
  const compiled = compile(files, name);
  if (!compiled.ok) return { compiled, notes: [] };
  return { compiled, notes: layoutNotes(await layout(compiled), canTurn(compiled)) };
}

function diagnosticsOf(compiled: Compiled) {
  return compiled.diagnostics.map((item) => ({ ...item, fix: item.fix?.text }));
}

const operationSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set_series"), series: ChartSeries }).describe("Replace or add chart data by stable series ID; other series/comments are preserved"),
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
  z.object({ op: z.literal("pin"), id: z.string(), x: z.number(), y: z.number() }).describe("Fix a node's top-left corner (or a group's) at x, y in layout units; graph kinds only. render_diagram returns each node's current position"),
  z.object({ op: z.literal("unpin"), id: z.string().optional().describe("Omit to remove every pin") }),
]);

function kindEditCapabilities(kind: (typeof DIAGRAM_KINDS)[number]) {
  const spec = KINDS[kind];
  const supportsConnect = spec.relations !== "none";
  const supportsFields = spec.syntax === "records";
  const supportsPins = spec.layout === "layered";
  const supportedOperations: string[] = ["add_node", "remove", "rename", "set_label", "set_attr"];
  if (supportsConnect) supportedOperations.push("connect", "disconnect");
  if (supportsFields) supportedOperations.push("add_field", "remove_field");
  if (supportsPins) supportedOperations.push("pin", "unpin");
  if (kind === "chart") supportedOperations.push("set_series");
  return {
    nodeTypes: spec.nodeTypes,
    supportedOperations,
    supportsConnect,
    supportsFields,
    supportsPins,
    relations: spec.relations,
    layout: spec.layout,
  };
}

function editCapabilities() {
  return {
    operations: ["add_node", "remove", "rename", "set_label", "set_attr", "connect", "disconnect", "add_field", "remove_field", "set_series", "pin", "unpin"],
    globalRestrictions: { maxOperationsPerEdit: 100 },
    kinds: Object.fromEntries(DIAGRAM_KINDS.map((kind) => [kind, kindEditCapabilities(kind)])),
  };
}

export function createCloudServer(env: Env, user: User): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "list_kinds",
    { title: "List diagram kinds", description: "Every kind dg can draw, with what it is for and a short example. Use it to pick the right kind.", annotations: { readOnlyHint: true } },
    async () => text(listKinds()),
  );

  server.registerTool(
    "language_reference",
    {
      title: "Language reference",
      description: "How to write dg. With kind, that kind's syntax and an example (a few hundred tokens); without, the full reference. Prefer a kind to keep the response short.",
      inputSchema: { kind: z.enum(DIAGRAM_KINDS).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ kind }) => text(kind === undefined ? buildReference() : kindReference(KINDS[kind])),
  );

  server.registerTool(
    "list_icons",
    {
      title: "Find icons",
      description: "Cloud and technology icon names for architecture diagrams, filtered by words such as 'aws queue'.",
      inputSchema: { query: z.string().max(200).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ query }) => text(listIcons(query)),
  );

  server.registerTool(
    "list_workspaces",
    {
      title: "List workspaces",
      description: "The personal workspace and the teams this account belongs to, with the role in each. Pass a team's name as workspace to the other tools.",
      annotations: { readOnlyHint: true },
    },
    async () =>
      guarded(async () => {
        const teams = await listTeams(env, user);
        return text([{ workspace: PERSONAL, role: "owner" }, ...teams.map((team) => ({ workspace: team.name, role: team.role, members: team.members }))]);
      }),
  );

  server.registerTool(
    "list_diagrams",
    {
      title: "List my diagrams",
      description: "The diagrams saved in this account: name, title, kind, version, when it changed and whether it is shared. Optional words narrow the list.",
      inputSchema: { workspace: workspaceSchema, query: z.string().max(200).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ query, workspace }) =>
      guarded(async () => {
        const space = await resolveSpace(env, user, workspace);
        const { diagrams } = await listDiagrams(env, user, space, false);
        const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
        const found = diagrams.filter((diagram) => words.every((word) => [diagram.name, diagram.title ?? "", diagram.kind].join(" ").toLowerCase().includes(word)));
        return text(found.map((diagram) => ({ ...diagram, updatedAt: new Date(diagram.updatedAt).toISOString(), editor: editorUrl(env, diagram.name, workspace === undefined ? undefined : space) })));
      }),
  );

  server.registerTool(
    "read_diagram",
    { title: "Read a diagram", description: "The text of a saved diagram, with its kind, title and version.", inputSchema: { workspace: workspaceSchema, name: nameSchema }, annotations: { readOnlyHint: true } },
    async ({ name, workspace }) =>
      guarded(async () => {
        const space = await resolveSpace(env, user, workspace);
        await requireRole(env, user, space, "read");
        const row = await existing(env, space, name);
        return text({ name: row.name, kind: row.kind, title: row.title, version: row.version, editor: editorUrl(env, row.name, space), source: await readCurrent(env, row) });
      }),
  );

  server.registerTool(
    "validate_diagram",
    {
      title: "Check a diagram",
      description: "Errors and warnings (with line, column and fix) plus layout notes, without saving. Files in the account can be used with 'use'.",
      inputSchema: { workspace: workspaceSchema, source: sourceSchema, name: nameSchema.optional().describe("The name it will be saved as, if known") },
      annotations: { readOnlyHint: true },
    },
    async ({ source, name, workspace }) =>
      guarded(async () => {
        const space = await resolveSpace(env, user, workspace);
        await requireRole(env, user, space, "read");
        const { compiled, notes } = await check(env, space, name === undefined ? DRAFT_NAME : readName(name), source);
        return text({ ok: compiled.ok, kind: compiled.doc.kind, title: compiled.doc.title, diagnostics: diagnosticsOf(compiled), layoutNotes: notes });
      }),
  );

  server.registerTool(
    "render_diagram",
    {
      title: "Render a diagram",
      description: "A PNG to look at, of a saved diagram (name) or of text (source), plus layout notes. Check the picture before saving.",
      inputSchema: { workspace: workspaceSchema, name: nameSchema.optional(), source: sourceSchema.optional(), theme: z.enum(["light", "dark"]).default("light") },
      annotations: { readOnlyHint: true },
    },
    async ({ name, source, theme, workspace }) =>
      guarded(async () => {
        const space = await resolveSpace(env, user, workspace);
        await requireRole(env, user, space, "read");
        if (name === undefined && source === undefined) return failure("pass name or source");
        const entry = name === undefined ? DRAFT_NAME : readName(name);
        const files = await spaceFiles(env, space);
        if (source !== undefined) files[entry] = source;
        else if (!(entry in files)) throw new HttpError(404, `there is no ${entry} in this account`);
        const { compiled, notes } = await check(env, space, entry, files[entry]!);
        if (!compiled.ok) return failure("the diagram has errors; fix them first", diagnosticsOf(compiled));
        const raster = await renderRaster({ files, entry, theme, scale: PREVIEW_SCALE, source: false });
        if (!("bytes" in raster)) return failure("the diagram has errors; fix them first");
        return {
          content: [
            { type: "image", data: Buffer.from(raster.bytes).toString("base64"), mimeType: "image/png" },
            { type: "text", text: notes.length === 0 ? `${compiled.doc.kind} diagram, no layout problems` : `Layout notes:\n- ${notes.join("\n- ")}` },
          ],
        };
      }),
  );

  server.registerTool(
    "preview_changes",
    {
      title: "Preview changes to a diagram",
      description:
        "Render a candidate source and show the semantic diff and quality report against the saved diagram, without writing anything or spending save allowance. Use this before write_diagram.",
      inputSchema: { workspace: workspaceSchema, name: nameSchema, source: sourceSchema, theme: z.enum(["light", "dark"]).default("light") },
      annotations: { readOnlyHint: true },
    },
    async ({ name, source, workspace, theme }) =>
      guarded(async () => {
        const space = await resolveSpace(env, user, workspace);
        await requireRole(env, user, space, "read");
        const file = readName(name);
        const body = readSource(source);
        const files = await spaceFiles(env, space);
        const current = files[file];
        const { compiled, notes } = await check(env, space, file, body);
        if (!compiled.ok) return failure(`${file} has errors, so it was not previewed`, diagnosticsOf(compiled));
        const afterFiles = { ...files, [file]: body };
        const raster = await renderRaster({ files: afterFiles, entry: file, theme, scale: PREVIEW_SCALE, source: false });
        if (!("bytes" in raster)) return failure(`${file} has errors, so it was not previewed`, diagnosticsOf(compiled));
        const diff = current === undefined ? undefined : await semanticDiff(env, space, file, current, body);
        return {
          content: [
            { type: "image", data: Buffer.from(raster.bytes).toString("base64"), mimeType: "image/png" },
            {
              type: "text",
              text: JSON.stringify(
                {
                  saved: current !== undefined,
                  diff,
                  qualityReport: notes,
                  kind: compiled.doc.kind,
                  title: compiled.doc.title,
                },
                null,
                2,
              ),
            },
          ],
        };
      }),
  );

  server.registerTool(
    "write_diagram",
    {
      title: "Save a diagram",
      description:
        "Create a diagram or replace one's text in the account. A diagram with errors is not saved; the errors come back with fixes. To update an existing diagram you must pass the revision returned by read_diagram; a stale revision returns a 409 conflict with a semantic diff. Each successful save is a new version the user can undo from History.",
      inputSchema: {
        workspace: workspaceSchema,
        name: nameSchema,
        source: sourceSchema,
        revision: z.string().max(200).optional().describe("The revision from read_diagram; required when updating an existing diagram"),
        idempotencyKey: z.string().max(128).optional().describe("Optional idempotency key so the same write can be retried safely"),
      },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    async ({ name, source, workspace, revision, idempotencyKey }) =>
      guarded(async () => {
        const space = await resolveSpace(env, user, workspace);
        await requireRole(env, user, space, "write");
        const file = readName(name);
        const body = readSource(source);
        const { compiled, notes } = await check(env, space, file, body);
        if (!compiled.ok) return failure(`${file} has errors, so it was not saved`, diagnosticsOf(compiled));
        const row = await findByName(env, space, file);
        if (row) {
          if (revision === undefined) {
            return failure(
              `write_diagram now requires a revision to update an existing diagram. Read ${file} first and pass its revision. Unconditional writes are deprecated and no longer allowed for safety.`,
              { status: 409, code: "REVISION_REQUIRED", currentRevision: sourceRevision(row), currentVersion: row.version },
            );
          }
          const saved = await saveDiagram(env, user, row.id, body, row.version, true, revision, idempotencyKey);
          return text({ saved: file, created: false, version: saved.version, revision: saved.revision, editor: editorUrl(env, file, space), warnings: diagnosticsOf(compiled), layoutNotes: notes });
        }
        const saved = await createDiagram(env, user, space, file, body, idempotencyKey);
        return text({ saved: file, created: true, version: saved.version, revision: saved.revision, editor: editorUrl(env, file, space), warnings: diagnosticsOf(compiled), layoutNotes: notes });
      }),
  );

  server.registerTool(
    "edit_diagram",
    {
      title: "Edit a diagram with structured operations",
      description:
        "Apply small structured operations to a saved diagram. Call get_capabilities first to learn which operations each kind supports. Requires the current revision from read_diagram; a stale revision returns a 409 conflict with a semantic diff. Invalid edits are not saved; valid but semantically questionable edits return warnings but are still saved.",
      inputSchema: {
        diagramId: z.string().max(80).describe("The diagram ID from list_diagrams or read_diagram"),
        expectedRevision: z.string().max(200).describe("The current revision from read_diagram"),
        operations: z.array(operationSchema).min(1).max(100),
        idempotencyKey: z.string().max(128).optional().describe("Optional idempotency key so the same edit can be retried safely"),
      },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    async ({ diagramId, expectedRevision, operations, idempotencyKey }) =>
      guarded(async () => {
        const row = await access(env, user, diagramId, "write");
        const files = await spaceFiles(env, row.space);
        const current = files[row.name];
        if (current === undefined) throw new HttpError(404, "diagram not found");
        let edited: string;
        try {
          edited = editSource(current, operations as EditOperation[]);
        } catch (error) {
          if (error instanceof EditError) {
            return failure("the edit is not valid", { code: "EDIT_INVALID", message: error.message });
          }
          throw error;
        }
        const { compiled, notes } = await check(env, row.space, row.name, edited);
        if (!compiled.ok) return failure("the edited diagram has errors, so it was not saved", diagnosticsOf(compiled));
        const saved = await saveDiagram(env, user, row.id, edited, row.version, false, expectedRevision, idempotencyKey, "edit");
        return text({
          saved: row.name,
          created: false,
          version: saved.version,
          revision: saved.revision,
          source: edited,
          diagnostics: diagnosticsOf(compiled),
          layoutNotes: notes,
          editor: editorUrl(env, row.name, row.space),
        });
      }),
  );

  server.registerTool(
    "get_capabilities",
    {
      title: "Get edit capabilities",
      description: "The structured operations each diagram kind supports, plus global limits. Use before edit_diagram.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => text(editCapabilities()),
  );

  server.registerTool(
    "delete_diagram",
    {
      title: "Delete a diagram",
      description: "Remove a diagram from the account, with its history and share link. Only do this when the user asked for it.",
      inputSchema: { workspace: workspaceSchema, name: nameSchema },
      annotations: { destructiveHint: true },
    },
    async ({ name, workspace }) =>
      guarded(async () => {
        const row = await existing(env, await resolveSpace(env, user, workspace), name);
        await deleteDiagram(env, user, row.id);
        return text(`Deleted ${row.name}.`);
      }),
  );

  server.registerTool(
    "share_diagram",
    {
      title: "Share a diagram",
      description: "Turn a view-only link on or off. On returns the page link and an image link for docs and READMEs.",
      inputSchema: { workspace: workspaceSchema, name: nameSchema, on: z.boolean().default(true) },
      annotations: { idempotentHint: true },
    },
    async ({ name, on, workspace }) =>
      guarded(async () => {
        const row = await existing(env, await resolveSpace(env, user, workspace), name);
        const token = await setShare(env, user, row.id, on);
        if (!token) return text(`Sharing is off for ${row.name}; its old links no longer work.`);
        return text({ page: `${env.APP_URL}/s/${token}`, image: `${env.APP_URL}/s/${token}.svg`, png: `${env.APP_URL}/s/${token}.png` });
      }),
  );

  server.registerTool(
    "diagram_history",
    {
      title: "Diagram history",
      description: "The saved versions of a diagram, newest first. Read one with read_version.",
      inputSchema: { workspace: workspaceSchema, name: nameSchema },
      annotations: { readOnlyHint: true },
    },
    async ({ name, workspace }) =>
      guarded(async () => {
        const row = await existing(env, await resolveSpace(env, user, workspace), name);
        const versions = await listVersions(env, user, row.id);
        return text(versions.map((version) => ({ ...version, createdAt: new Date(version.createdAt).toISOString() })));
      }),
  );

  server.registerTool(
    "read_version",
    {
      title: "Read an older version",
      description: "The text of one saved version. To bring it back, pass it to write_diagram.",
      inputSchema: { workspace: workspaceSchema, name: nameSchema, version: z.number().int().positive() },
      annotations: { readOnlyHint: true },
    },
    async ({ name, version, workspace }) =>
      guarded(async () => {
        const row = await existing(env, await resolveSpace(env, user, workspace), name);
        return text({ name: row.name, version, source: await readVersion(env, user, row.id, version) });
      }),
  );

  return server;
}

export async function handleMcp(request: Request, env: Env, user: User): Promise<Response> {
  const server = createCloudServer(env, user);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    void server.close();
  }
}
