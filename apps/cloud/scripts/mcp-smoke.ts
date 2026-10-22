import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

const URL_ = process.env.DG_URL ?? "http://127.0.0.1:8787/mcp";
const TOKEN = process.env.DG_TOKEN;
const NAME = "mcp-smoke-test.dg";
const SOURCE = 'flow "Smoke test"\nstart a "Start"\nend b "Done"\na -> b\n';

if (!TOKEN) {
  console.error("set DG_TOKEN to an access token from the Agents page");
  process.exit(2);
}

function textOf(result: CallToolResult): string {
  return result.content.flatMap((item) => (item.type === "text" ? [item.text] : [])).join("\n");
}

function expect(ok: boolean, label: string): void {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) process.exitCode = 1;
}

const client = new Client({ name: "dg-smoke", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(URL_), { requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } } }));
const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as CallToolResult;

const { tools } = await client.listTools();
expect(tools.some((tool) => tool.name === "write_diagram"), `lists ${tools.length} tools`);
expect((await call("write_diagram", { name: NAME, source: "flow\nfoo bar" })).isError === true, "refuses a diagram with errors");
expect(!(await call("write_diagram", { name: NAME, source: SOURCE })).isError, "saves a valid diagram");
expect(textOf(await call("read_diagram", { name: NAME })).includes("Smoke test"), "reads it back");
expect((await call("render_diagram", { name: NAME })).content.some((item) => item.type === "image"), "renders a PNG");
expect(textOf(await call("list_diagrams", { query: "smoke" })).includes(NAME), "finds it in the list");
expect(textOf(await call("delete_diagram", { name: NAME })).startsWith("Deleted"), "deletes it");
await client.close();
