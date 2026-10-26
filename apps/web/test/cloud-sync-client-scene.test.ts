import { afterEach, describe, expect, it, vi } from "vitest";
import { CloudSync } from "../src/shared/cloud.ts";

vi.mock("@dg/core/portable", () => ({
  compile: vi.fn((files: Record<string, string>, name: string) => {
    if (name === "model.dg") {
      return { ok: true, doc: { nodes: Array.from({ length: 41 }, (_, i) => ({ id: `n${i}` })) } };
    }
    return { ok: true, doc: { nodes: [{ id: "dep" }] } };
  }),
  layout: vi.fn(async (compiled: { doc: { nodes: unknown[] } }) => ({
    nodes: compiled.doc.nodes,
    edges: [],
  })),
}));

type Call = { method: string; path: string; body?: Record<string, unknown> };

function diagram(name: string, id: string, version = 1): { id: string; name: string; kind: string; title: null; version: number; size: number; shared: boolean; updatedAt: number } {
  return { id, name, kind: "flow", title: null, version, size: 4, shared: false, updatedAt: 0 };
}

function fakeServer(reply: (call: Call) => Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const call: Call = { method: init.method ?? "GET", path, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) };
    calls.push(call);
    return reply(call);
  });
  return calls;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const serviceNodes = Array.from({ length: 41 }, (_, i) => `service svc${i}`).join("\n");
const modelDsl = `model\n${serviceNodes}`;

afterEach(() => vi.unstubAllGlobals());

describe("cloud sync client scene", () => {
  it("POSTs create then a nonempty client scene with revision", async () => {
    const calls = fakeServer((call) => {
      if (call.method === "POST" && call.path === "/api/diagrams") {
        return json({ ...diagram("model.dg", "m-id", 1), revision: "r1" }, 201);
      }
      if (call.method === "POST" && call.path === "/api/diagrams/m-id/client-scene") {
        return json({ ok: true }, 200);
      }
      return new Response(null, { status: 204 });
    });

    const sync = new CloudSync(undefined, { diagrams: [], sources: {} }, vi.fn(), vi.fn());
    sync.schedule({ "model.dg": modelDsl });
    await sync.flush();

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "POST /api/diagrams",
      "POST /api/diagrams/m-id/client-scene",
    ]);
    const sceneCall = calls[1]!;
    expect(sceneCall.body?.revision).toBe("r1");
    expect(sceneCall.body?.scene).toBeTruthy();
    expect(Object.keys(sceneCall.body!.scene as Record<string, unknown>).length).toBeGreaterThan(0);
  });

  it("retries the scene upload on a second unchanged flush without recreating", async () => {
    const calls = fakeServer((call) => {
      if (call.method === "POST" && call.path === "/api/diagrams") {
        return json({ ...diagram("model.dg", "m-id", 1), revision: "r1" }, 201);
      }
      if (call.method === "POST" && call.path === "/api/diagrams/m-id/client-scene") {
        return json({ ok: true }, 200);
      }
      return new Response(null, { status: 204 });
    });

    const sync = new CloudSync(undefined, { diagrams: [], sources: {} }, vi.fn(), vi.fn());
    sync.schedule({ "model.dg": modelDsl });
    await sync.flush();
    sync.schedule({ "model.dg": modelDsl });
    await sync.flush();

    expect(calls.filter((call) => call.method === "POST" && call.path === "/api/diagrams")).toHaveLength(1);
    expect(calls.filter((call) => call.path === "/api/diagrams/m-id/client-scene")).toHaveLength(2);
  });

  it("reuploads the dependent large diagram scene when a dependency changes", async () => {
    const calls = fakeServer((call) => {
      if (call.method === "PUT" && call.path === "/api/diagrams/d-id") {
        return json(diagram("dep.dg", "d-id", 2));
      }
      if (call.method === "POST" && call.path === "/api/diagrams/m-id/client-scene") {
        return json({ ok: true }, 200);
      }
      return new Response(null, { status: 204 });
    });

    const sync = new CloudSync(
      undefined,
      {
        diagrams: [{ ...diagram("model.dg", "m-id", 1), revision: "r1" }, diagram("dep.dg", "d-id", 1)],
        sources: { "model.dg": modelDsl, "dep.dg": "dep v1" },
      },
      vi.fn(),
      vi.fn(),
    );

    sync.schedule({ "model.dg": modelDsl, "dep.dg": "dep v1" });
    await sync.flush();
    sync.schedule({ "model.dg": modelDsl, "dep.dg": "dep v2" });
    await sync.flush();

    expect(calls.filter((call) => call.method === "PUT" && call.path === "/api/diagrams/d-id")).toHaveLength(1);
    expect(calls.filter((call) => call.path === "/api/diagrams/m-id/client-scene")).toHaveLength(2);
  });

  it("retries a 503 scene upload without a duplicate create", async () => {
    let sceneAttempts = 0;
    const calls = fakeServer((call) => {
      if (call.method === "POST" && call.path === "/api/diagrams") {
        return json({ ...diagram("model.dg", "m-id", 1), revision: "r1" }, 201);
      }
      if (call.method === "POST" && call.path === "/api/diagrams/m-id/client-scene") {
        sceneAttempts += 1;
        return sceneAttempts === 1 ? json({ error: "unavailable" }, 503) : json({ ok: true }, 200);
      }
      return new Response(null, { status: 204 });
    });

    const states: string[] = [];
    const sync = new CloudSync(undefined, { diagrams: [], sources: {} }, (state) => states.push(state), vi.fn());
    sync.schedule({ "model.dg": modelDsl });
    await sync.flush();
    await sync.flush();

    expect(calls.filter((call) => call.method === "POST" && call.path === "/api/diagrams")).toHaveLength(1);
    expect(calls.filter((call) => call.path === "/api/diagrams/m-id/client-scene")).toHaveLength(2);
    expect(states).toContain("saved");
  });
});