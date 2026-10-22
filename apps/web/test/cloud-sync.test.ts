import { afterEach, describe, expect, it, vi } from "vitest";
import { CloudSync, type RemoteDiagram, type SyncState } from "../src/shared/cloud.ts";

type Call = { method: string; path: string; body?: Record<string, unknown> };

function diagram(name: string, id: string, version = 1): RemoteDiagram {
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

afterEach(() => vi.unstubAllGlobals());

describe("cloud sync", () => {
  it("creates new files, saves changed ones and deletes removed ones", async () => {
    const calls = fakeServer((call) => {
      if (call.method === "POST") return json(diagram(String(call.body!.name), "new-id"), 201);
      if (call.method === "PUT") return json(diagram("a.dg", "a-id", 2));
      return new Response(null, { status: 204 });
    });
    const states: SyncState[] = [];
    const sync = new CloudSync(
      undefined,
      { diagrams: [diagram("a.dg", "a-id"), diagram("gone.dg", "gone-id"), diagram("same.dg", "same-id")], sources: { "a.dg": "flow", "gone.dg": "flow", "same.dg": "flow" } },
      (state) => states.push(state),
      () => undefined,
    );
    sync.schedule({ "a.dg": "flow\nstart s", "same.dg": "flow", "b.dg": "sequence" });
    await sync.flush();
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual(["PUT /api/diagrams/a-id", "POST /api/diagrams", "DELETE /api/diagrams/gone-id"]);
    expect(calls[0]!.body).toEqual({ source: "flow\nstart s", version: 1, checkpoint: false });
    expect(sync.idOf("b.dg")).toBe("new-id");
    expect(states.at(-1)).toBe("saved");
  });

  it("sends the new version on the next save", async () => {
    const calls = fakeServer(() => json(diagram("a.dg", "a-id", 2)));
    const sync = new CloudSync(undefined, { diagrams: [diagram("a.dg", "a-id")], sources: { "a.dg": "flow" } }, () => undefined, () => undefined);
    sync.schedule({ "a.dg": "flow\n# one" });
    await sync.flush();
    sync.schedule({ "a.dg": "flow\n# two" });
    await sync.flush();
    expect(calls.map((call) => call.body?.version)).toEqual([1, 2]);
  });

  it("hands a conflict to the editor instead of retrying", async () => {
    fakeServer(() => json({ error: "this diagram changed somewhere else; reload it before saving" }, 409));
    const conflict = vi.fn();
    const states: SyncState[] = [];
    const sync = new CloudSync(undefined, { diagrams: [diagram("a.dg", "a-id")], sources: { "a.dg": "flow" } }, (state) => states.push(state), conflict);
    sync.schedule({ "a.dg": "flow\n# edit" });
    await sync.flush();
    expect(conflict).toHaveBeenCalledOnce();
    expect(states.at(-1)).toBe("error");
  });
});

describe("cloud sync in a team workspace", () => {
  it("creates new files in that workspace", async () => {
    const calls = fakeServer((call) => json(diagram(String(call.body!.name), "id"), 201));
    const sync = new CloudSync("t:team-1", { diagrams: [], sources: {} }, () => undefined, () => undefined);
    sync.schedule({ "x.dg": "flow" });
    await sync.flush();
    expect(calls[0]!.body).toEqual({ name: "x.dg", source: "flow", space: "t:team-1" });
  });
});
