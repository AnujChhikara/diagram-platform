import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.ts";

type Content = { type: string; text?: string; data?: string; mimeType?: string };

let client: Client;
const workdir = mkdtempSync(join(tmpdir(), "dg-mcp-"));

async function call(name: string, args: Record<string, unknown> = {}): Promise<{ isError?: boolean; content: Content[] }> {
  return (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Content[] };
}

function json(result: { content: Content[] }): Record<string, unknown> {
  return JSON.parse(result.content[0]!.text!) as Record<string, unknown>;
}

beforeAll(async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer().connect(serverSide);
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
});

describe("dg MCP server", () => {
  it("lists the tools agents need", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "edit",
      "export",
      "format",
      "get_example",
      "import_diagram",
      "import_mermaid",
      "language_reference",
      "list_examples",
      "list_icons",
      "list_kinds",
      "optimize_layout",
      "quality",
      "render",
      "validate",
    ]);
  });

  it("serves the whole reference or one kind", async () => {
    const all = (await call("language_reference")).content[0]!.text!;
    const one = (await call("language_reference", { kind: "state" })).content[0]!.text!;
    expect(all).toContain("## Project plan: gantt");
    expect(one).toContain("## State machine: state");
    expect(one.length).toBeLessThan(all.length / 5);
  });

  it("lists every kind with an example", async () => {
    const kinds = JSON.parse((await call("list_kinds")).content[0]!.text!) as { kind: string; example: string }[];
    expect(kinds.map((kind) => kind.kind)).toContain("swimlane");
    expect(kinds.every((kind) => kind.example.startsWith(kind.kind))).toBe(true);
  });

  it("accepts a JSON model and returns one", async () => {
    const model = { kind: "state", nodes: [{ id: "idle", type: "state", attrs: {} }, { id: "busy", type: "state", attrs: {} }], edges: [{ id: "e", from: "idle", to: "busy", style: "sync", label: "go" }] };
    const rendered = await call("render", { model });
    expect(rendered.content[0]).toMatchObject({ type: "image" });
    const checked = json(await call("validate", { model, include_model: true }));
    expect(checked.source).toBe('state\n\nstate idle\nstate busy\n\nidle -> busy "go"\n');
    expect((checked.model as { kind: string }).kind).toBe("state");
  });

  it("explains a model that does not fit the schema", async () => {
    const result = await call("validate", { model: { kind: "nope", nodes: [] } });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("kind");
  });

  it("imports Mermaid", async () => {
    const result = json(await call("import_mermaid", { mermaid: "sequenceDiagram\n  A->>B: hi" }));
    expect(result.source).toBe("sequence\n\nA -> B: hi\n");
    expect((await call("import_mermaid", { mermaid: "pie" })).isError).toBe(true);
  });

  it("asks for exactly one input", async () => {
    const result = await call("validate", { source: "flow", path: "x.dg" });
    expect(result.isError).toBe(true);
  });

  it("validates with fixes and an outline", async () => {
    const result = json(await call("validate", { source: "flow\nstep review\nreveiw -> done" }));
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toMatchObject([{ code: "W201", fix: { text: "review" } }]);
    expect(result.nodes).toEqual([{ id: "review", type: "step" }]);
  });

  it("resolves use from the files it is given", async () => {
    const result = json(
      await call("validate", { source: "sequence\nuse ./system.dg\napi -> dbb: read", files: { "system.dg": "model m\nservice api\nstore db" } }),
    );
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toMatchObject([{ code: "E104", fix: { text: "db" } }]);
  });

  it("renders a PNG image the agent can look at", async () => {
    const result = await call("render", { source: "sequence\na -> b: hi" });
    expect(result.content[0]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(Buffer.from(result.content[0]!.data!, "base64").subarray(1, 4).toString()).toBe("PNG");
  });

  it("refuses to render a broken diagram and says why", async () => {
    const result = await call("render", { source: "flow\nsetp a" });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("E102");
  });

  it("edits a file on disk and writes it back", async () => {
    const path = join(workdir, "plan.dg");
    writeFileSync(path, "gantt\n\ntask a 2d\n");
    const result = json(await call("edit", { path, write: true, operations: [{ op: "add_node", id: "b", type: "task", label: "B", attrs: { duration: "3d", after: "a" } }] }));
    expect(result.ok).toBe(true);
    expect(readFileSync(path, "utf8")).toBe('gantt\n\ntask a 2d\ntask b "B" 3d after a\n');
  });

  it("reports a bad edit without writing", async () => {
    const result = await call("edit", { source: "flow\nstep a", operations: [{ op: "rename", id: "a", to: "1bad" }] });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("not a valid id");
  });

  it("exports SVG and a Google Docs PNG", async () => {
    const svg = json(await call("export", { source: "flow\na -> b", output: join(workdir, "flow.svg") }));
    expect(svg.format).toBe("svg");
    expect(readFileSync(join(workdir, "flow.svg"), "utf8")).toContain("prefers-color-scheme");
    const docs = json(await call("export", { source: "flow\na -> b", output: join(workdir, "flow.png"), format: "docs" }));
    expect(docs.format).toBe("docs");
    expect(readFileSync(join(workdir, "flow.png")).subarray(1, 4).toString()).toBe("PNG");
  });

  it("exports PDF and JPEG by extension, with the source in SVGs unless turned off", async () => {
    expect(json(await call("export", { source: "flow\na -> b", output: join(workdir, "flow.pdf") })).format).toBe("pdf");
    expect(readFileSync(join(workdir, "flow.pdf")).subarray(0, 5).toString()).toBe("%PDF-");
    expect(json(await call("export", { source: "flow\na -> b", output: join(workdir, "flow.jpg") })).format).toBe("jpeg");
    expect(readFileSync(join(workdir, "flow.svg"), "utf8")).toContain('<metadata id="dg-source">');
    await call("export", { source: "flow\na -> b", output: join(workdir, "plain.svg"), include_source: false });
    expect(readFileSync(join(workdir, "plain.svg"), "utf8")).not.toContain("dg-source");
  });

  it("imports other formats with import_diagram", async () => {
    const result = json(await call("import_diagram", { text: "a -> b: calls\nb.shape: cylinder" }));
    expect(result).toMatchObject({ format: "d2", kind: "architecture" });
    expect(result.source).toContain("store b");
    expect((await call("import_diagram", { text: "@startgantt\n@endgantt" })).isError).toBe(true);
  });

  it("exports Mermaid as text with notes", async () => {
    const result = json(await call("export", { source: 'c4\ncontainer api "API" tech=Go', output: "-", format: "mermaid" }));
    expect(result.text).toContain('api["API<br>[Go]"]');
    expect((result.notes as string[])[0]).toContain("C4 becomes a flowchart");
  });

  it("gets examples by name and rejects paths outside the examples", async () => {
    expect((await call("get_example", { name: "assign-ticket.dg" })).content[0]!.text).toContain("flow");
    expect((await call("get_example", { name: "../package.json" })).isError).toBe(true);
  });

  it("returns a structured quality report", async () => {
    const result = json(await call("quality", { source: "flow\na -> b" })) as { ok: boolean; score: number; summary: { errors: number }; target: { name: string } };
    expect(result.ok).toBe(true);
    expect(typeof result.score).toBe("number");
    expect(result.summary.errors).toBe(0);
    expect(result.target.name).toBe("docs");
  });

  it("reports quality problems for low-contrast colours", async () => {
    const result = await call("quality", {
      source: 'flow\na -> b\n\ncolors {\n  background "#ffffff"\n  text "#eeeeee"\n}\n',
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("contrast");
  });
});

describe("optimize_layout", () => {
  const FIXTURE = fileURLToPath(new URL("../../../evals/quality-corpus/cases/usecase/dense-clinic-booking.dg", import.meta.url));

  it("is advertised as read-only with no output or write parameter", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((item) => item.name === "optimize_layout");
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true, destructiveHint: false });
    expect(Object.keys(tool?.inputSchema.properties ?? {})).not.toEqual(expect.arrayContaining(["output", "write"]));
  });

  it("proposes a direction for a severe fixture without touching the file", async () => {
    const path = join(workdir, "clinic-optimize.dg");
    writeFileSync(path, readFileSync(FIXTURE, "utf8"));
    const before = readFileSync(path, "utf8");
    const result = json(await call("optimize_layout", { path }));
    expect(readFileSync(path, "utf8")).toBe(before);
    expect(result).toMatchObject({ applied: false, saved: false });
    const optimization = result.optimization as { presetId: string; chosenDirection: string; before: { severeErrors: number }; after: { severeErrors: number } };
    expect(optimization.presetId).toBe("google-docs");
    expect(optimization.before.severeErrors).toBe(1);
    expect(optimization.after.severeErrors).toBe(0);
    expect(optimization.chosenDirection).toBe("down");
  });

  it("reports specialized kinds as advice only", async () => {
    const result = json(await call("optimize_layout", { source: "gantt\n\ntask a 2d\n" })) as { optimization: { chosenDirection: null; recommendations: string[] } };
    expect(result.optimization.chosenDirection).toBeNull();
    expect(result.optimization.recommendations.some((item) => item.includes("specialized"))).toBe(true);
  });

  it("returns a normal tool error for an unknown preset", async () => {
    const result = await call("optimize_layout", { source: "flow\na -> b", preset: "nope" });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("unknown preset nope");
  });

  it("returns the structured diagnostics for a diagram with errors", async () => {
    const result = await call("optimize_layout", { source: "flow\nsetp a" });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("E102");
  });

  it("refuses diagrams over the node bound with a clear message", async () => {
    const source = `flow\n${Array.from({ length: 501 }, (_, i) => `step n${i}`).join("\n")}`;
    const result = await call("optimize_layout", { source });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("limited to 500 declared nodes");
  });
});

it('discovers and edits the new chart family through the real MCP transport',async()=>{
 const kinds=JSON.parse((await call('list_kinds')).content[0]!.text!);
 expect(kinds.find((k:{kind:string})=>k.kind==='chart').aliases).toContain('scatter');
 const source='chart\nplot bar\ncategories ["A","B"]\nseries sales "Sales" [10,20]';
 const edited=await call('edit',{source,operations:[{op:'set_series',series:{id:'sales',values:[12,24]}}]});
 expect(edited.isError).not.toBe(true);expect(json(edited).source).toContain('[12,24]');
 const image=await call('render',{source:json(edited).source,format:'png',scale:1});
 expect(image.isError).not.toBe(true);expect(image.content.some(c=>c.type==='image'&&c.mimeType==='image/png')).toBe(true);
});

describe("edit set_direction", () => {
  it("applies a layered direction through the edit tool", async () => {
    const result = json(await call("edit", { source: 'flow\nstep a "A"\nstep b "B"\na -> b\n', operations: [{ op: "set_direction", direction: "down" }] }));
    expect(result).toMatchObject({ ok: true });
    expect(result.source).toContain("direction down\n");
  });

  it("refuses set_direction on a sequence diagram with the existing edit error", async () => {
    const result = await call("edit", { source: "sequence\na -> b: hi\n", operations: [{ op: "set_direction", direction: "right" }] });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("laid out automatically");
  });
});
