// Regression tests for the stateless /mcp endpoint.
//
// Background: the handler used to run every request (including GET) through a fresh
// stateless WebStandardStreamableHTTPServerTransport and then close the server in a
// finally block. For GET that opened an SSE response and closed it immediately, so
// the official Streamable HTTP client saw a clean EOF and reconnected about every
// second, forever. The fix rejects non-POST methods with a 405 JSON-RPC error and
// `Allow: POST` before any server or transport is constructed, matching the official
// stateless Streamable HTTP contract.
//
// These tests use the real installed MCP client with an instrumented fetch routed
// through the real worker (worker.fetch) and a real Miniflare D1/R2 fixture with
// synthetic tokens. The engine module is mocked, as in the existing transport tests;
// nothing here measures raster/CPU work. Idle-window and workflow counts are logged
// as MCP_TRANSPORT_REPORT lines so the measurements are reproducible from the test
// output itself; they are not production telemetry.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// The engine module imports @resvg/resvg-wasm/index_bg.wasm, which vitest cannot
// resolve; mock it before the worker import so loading src/index.ts never touches
// the wasm. No test below renders.
vi.mock("../src/engine.ts", () => ({
  renderPresetFile: vi.fn(),
  renderRaster: vi.fn(),
  svgFor: vi.fn(),
  thumbnailFor: vi.fn(),
  lightSvgFor: vi.fn(),
  themeSvgFor: vi.fn(),
  viewerPng: vi.fn(),
}));

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import worker from "../src/index.ts";
import { createCloudServer } from "../src/mcp.ts";
import { bearerUser, createToken } from "../src/tokens.ts";
import { database, alice, bob } from "./helpers/database.ts";
import type { Env } from "../src/env.ts";

let env: Env;
let close: () => Promise<void>;
let aliceToken: string;
let bobToken: string;

beforeAll(async () => {
  const fixture = await database();
  env = fixture.env;
  close = fixture.close;
  aliceToken = (await createToken(env, alice, "transport test alice")).token;
  bobToken = (await createToken(env, bob, "transport test bob")).token;
});

afterAll(async () => close());

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM diagrams"),
    env.DB.prepare("DELETE FROM diagram_versions"),
    env.DB.prepare("DELETE FROM audit_log"),
    env.DB.prepare("DELETE FROM idempotency_keys"),
    env.DB.prepare("DELETE FROM account_daily_usage"),
    env.DB.prepare("UPDATE account_plans SET daily_new_diagrams=20, daily_saved_edits=1000 WHERE id='free'"),
  ]);
});

type Counts = { GET: number; POST: number; other: number; methods: Record<string, number> };
type D1Count = { prepare: number; batch: number };
type Probe = {
  fetcher: typeof fetch;
  counts: Counts;
  d1: D1Count;
  statuses: number[];
};

// A fetch that counts methods (and JSON-RPC method names on POST) and counts D1
// prepare/batch calls. With legacy=true it replicates the pre-fix lifecycle (fresh
// stateless transport per request, server closed in a finally) so the old reconnect
// loop can be reproduced side by side with the fixed worker without production
// traffic or real credentials.
function instrumentedFetch(options: { legacy?: boolean } = {}): Probe {
  const counts: Counts = { GET: 0, POST: 0, other: 0, methods: {} };
  const d1: D1Count = { prepare: 0, batch: 0 };
  const statuses: number[] = [];
  const db = env.DB as unknown as Record<string, unknown>;
  const countingDb = new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === "prepare") {
        return (...args: unknown[]) => {
          d1.prepare++;
          return (target.prepare as (...a: unknown[]) => unknown)(...args);
        };
      }
      if (prop === "batch") {
        return (...args: unknown[]) => {
          d1.batch++;
          return (target.batch as (...a: unknown[]) => unknown)(...args);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
  const countingEnv = { ...env, DB: countingDb } as unknown as Env;

  const fetcher: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    if (request.method === "GET") counts.GET++;
    else if (request.method === "POST") {
      counts.POST++;
      try {
        const body = (await request.clone().json()) as { method?: string; params?: { name?: string } };
        const name = body.method === "tools/call" ? `tools/call:${body.params?.name ?? "unknown"}` : (body.method ?? "unknown");
        counts.methods[name] = (counts.methods[name] ?? 0) + 1;
      } catch {
        counts.methods["unparseable"] = (counts.methods["unparseable"] ?? 0) + 1;
      }
    } else counts.other++;

    let response: Response;
    if (options.legacy === true) {
      // Pre-fix handleMcp lifecycle, kept only so the baseline can be reproduced.
      const user = await bearerUser(request, countingEnv);
      if (!user) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
      const server = createCloudServer(countingEnv, user);
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport);
      try {
        response = await transport.handleRequest(request);
      } finally {
        void server.close();
      }
    } else {
      response = await worker.fetch(request, countingEnv);
    }
    statuses.push(response.status);
    return response;
  };

  return { fetcher, counts, d1, statuses };
}

function setupClient(fetcher: typeof fetch, token: string, name: string) {
  const transport = new StreamableHTTPClientTransport(new URL(`${env.APP_URL}/mcp`), {
    fetch: fetcher,
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name, version: "1.0.0" });
  return { client, transport };
}

const mcpRequest = (method: string, headers: Record<string, string> = {}) =>
  new Request(`${env.APP_URL}/mcp`, { method, headers });

const authed = (token: string) => ({ Authorization: `Bearer ${token}` });

describe("handleMcp method rejection (the fix)", () => {
  it("rejects GET with 405, a JSON-RPC error body, a JSON content type and Allow: POST", async () => {
    const response = await worker.fetch(mcpRequest("GET", authed(aliceToken)), env);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(response.headers.get("content-type")).toContain("application/json");
    const body = (await response.json()) as { jsonrpc?: string; id?: unknown; error?: { code?: number; message?: string } };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.id).toBeNull();
    expect(body.error?.code).toBe(-32000);
  });

  it("rejects DELETE with the same 405 contract", async () => {
    const response = await worker.fetch(mcpRequest("DELETE", authed(aliceToken)), env);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(response.headers.get("content-type")).toContain("application/json");
    const body = (await response.json()) as { jsonrpc?: string; error?: { code?: number } };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.error?.code).toBe(-32000);
  });

  it("still requires a bearer token on /mcp (401 without one, no info exposure)", async () => {
    for (const method of ["GET", "POST", "DELETE"]) {
      const response = await worker.fetch(mcpRequest(method), env);
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain("Bearer");
    }
  });

  it("answers malformed JSON POST with a JSON-RPC parse error, not a crash", async () => {
    const response = await worker.fetch(
      new Request(`${env.APP_URL}/mcp`, {
        method: "POST",
        headers: { ...authed(aliceToken), "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: "{not json",
      }),
      env,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { jsonrpc?: string; error?: { code?: number } };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.error?.code).toBe(-32700);
  });

  it("answers an unsupported JSON-RPC method with Method not found", async () => {
    const response = await worker.fetch(
      new Request(`${env.APP_URL}/mcp`, {
        method: "POST",
        headers: { ...authed(aliceToken), "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "resources/list", params: {} }),
      }),
      env,
    );
    const body = (await response.json()) as { jsonrpc?: string; error?: { code?: number } };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.error?.code).toBe(-32601);
  });
});

describe("real client through the real worker", () => {
  it("initializes, lists tools and runs validate/write/read/delete", async () => {
    const probe = instrumentedFetch();
    const { client, transport } = setupClient(probe.fetcher, aliceToken, "transport-workflow");
    await client.connect(transport);
    const tools = (await client.listTools()).tools.map((tool) => tool.name);
    for (const expected of ["list_kinds", "validate_diagram", "write_diagram", "read_diagram", "delete_diagram"]) {
      expect(tools).toContain(expected);
    }

    const source = 'flow\nstep a "A"\nstep b "B"\na -> b\n';
    const validate = await client.callTool({ name: "validate_diagram", arguments: { name: "transport-check.dg", source } });
    expect(validate.isError).not.toBe(true);
    expect(String((validate.content as { text?: string }[])[0]?.text)).toContain('"ok": true');

    const write = await client.callTool({ name: "write_diagram", arguments: { name: "transport-check.dg", source } });
    expect(write.isError).not.toBe(true);

    const read = await client.callTool({ name: "read_diagram", arguments: { name: "transport-check.dg" } });
    expect(read.isError).not.toBe(true);
    expect(String((read.content as { text?: string }[])[0]?.text)).toContain('"version": 1');

    const remove = await client.callTool({ name: "delete_diagram", arguments: { name: "transport-check.dg" } });
    expect(remove.isError).not.toBe(true);

    await client.close();
    console.log("MCP_TRANSPORT_REPORT", JSON.stringify({ phase: "workflow", counts: probe.counts, d1: probe.d1, statuses: probe.statuses }));
  }, 30000);

  it("keeps accounts isolated: bob cannot list or read alice's diagram", async () => {
    const aliceProbe = instrumentedFetch();
    const aliceClient = setupClient(aliceProbe.fetcher, aliceToken, "transport-isolation-alice");
    await aliceClient.client.connect(aliceClient.transport);
    const source = 'flow\nstep a "A"\nstep b "B"\na -> b\n';
    await aliceClient.client.callTool({ name: "write_diagram", arguments: { name: "isolation-check.dg", source } });
    await aliceClient.client.close();

    const bobProbe = instrumentedFetch();
    const bobClient = setupClient(bobProbe.fetcher, bobToken, "transport-isolation-bob");
    await bobClient.client.connect(bobClient.transport);
    const list = await bobClient.client.callTool({ name: "list_diagrams", arguments: { query: "isolation-check" } });
    expect(list.isError).not.toBe(true);
    expect(JSON.parse(String((list.content as { text?: string }[])[0]?.text))).toEqual([]);
    const read = await bobClient.client.callTool({ name: "read_diagram", arguments: { name: "isolation-check.dg" } });
    expect(read.isError).toBe(true);
    await bobClient.client.close();
  }, 30000);

  it("makes no repeated requests while idle for ten advanced minutes", async () => {
    const probe = instrumentedFetch();
    const { client, transport } = setupClient(probe.fetcher, aliceToken, "transport-idle");
    await client.connect(transport);
    await client.listTools();
    const settled = { counts: { ...probe.counts, methods: { ...probe.counts.methods } }, d1: { ...probe.d1 } };

    vi.useFakeTimers();
    try {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    } finally {
      vi.useRealTimers();
    }

    expect(probe.counts.GET).toBe(settled.counts.GET);
    expect(probe.counts.POST).toBe(settled.counts.POST);
    expect(probe.d1.prepare).toBe(settled.d1.prepare);
    await client.close();
    console.log(
      "MCP_TRANSPORT_REPORT",
      JSON.stringify({ phase: "idle-10min", idle: { GET: 0, POST: 0, windowMinutes: 10 }, settled, d1: probe.d1 }),
    );
  }, 30000);

  it("compares equal idle windows: legacy reconnect loop vs fixed handler", async () => {
    const results: Record<string, { idleGet: number; idlePost: number; d1PrepareDelta: number; totalGets: number }> = {};
    for (const legacy of [true, false]) {
      const probe = instrumentedFetch({ legacy });
      const { client, transport } = setupClient(probe.fetcher, aliceToken, legacy ? "transport-baseline" : "transport-fixed");
      await client.connect(transport);
      await client.listTools();
      await new Promise((resolve) => setTimeout(resolve, 250));
      const start = { ...probe.counts, d1: { ...probe.d1 } };
      await new Promise((resolve) => setTimeout(resolve, 5000));
      const idleGet = probe.counts.GET - start.GET;
      const idlePost = probe.counts.POST - start.POST;
      results[legacy ? "baseline" : "fixed"] = {
        idleGet,
        idlePost,
        d1PrepareDelta: probe.d1.prepare - start.d1.prepare,
        totalGets: probe.counts.GET,
      };
      await client.close();
    }
    console.log("MCP_TRANSPORT_REPORT", JSON.stringify({ phase: "idle-5s-window", windowSeconds: 5, results }));
    // The legacy fixture reproduces the old close-200-SSE loop: roughly one GET per
    // second. The fixed handler must serve zero idle requests in the same window.
    expect(results.baseline!.idleGet).toBeGreaterThanOrEqual(3);
    expect(results.fixed).toEqual({ idleGet: 0, idlePost: 0, d1PrepareDelta: 0, totalGets: 1 });
  }, 45000);
});
