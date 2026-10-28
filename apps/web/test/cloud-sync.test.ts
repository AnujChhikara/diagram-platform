import { afterEach, describe, expect, it, vi } from "vitest";
import { CloudSync, type RemoteDiagram, type SyncState } from "../src/shared/cloud.ts";

/** Stand-in for the analytics core so creation/failure events are verifiable. */
const analytics = vi.hoisted(() => ({ captured: [] as Array<{ event: string; props?: Record<string, string | number | boolean> }> }));
vi.mock("../src/shared/analytics.ts", () => ({
  captureAnalytics: (event: string, props?: Record<string, string | number | boolean>) => {
    analytics.captured.push(props === undefined ? { event } : { event, props });
  },
}));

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

afterEach(() => {
  vi.unstubAllGlobals();
  analytics.captured.length = 0;
});

describe("cloud sync creation tracking", () => {
  it("fires dg_diagram_created once, on the confirmed createRemote result", async () => {
    const calls = fakeServer((call) => (call.method === "POST" ? json(diagram(String(call.body!.name), "new-id"), 201) : json(diagram("a.dg", "a-id", 2))));
    const sync = new CloudSync(undefined, { diagrams: [diagram("a.dg", "a-id")], sources: { "a.dg": "flow" } }, () => undefined, vi.fn());
    sync.schedule({ "a.dg": "flow\n# edited", "new.dg": 'sequence "Login"\n' });
    await sync.flush();
    expect(calls.some((call) => call.method === "POST" && call.body?.name === "new.dg")).toBe(true);
    expect(analytics.captured.filter((event) => event.event === "dg_diagram_created")).toEqual([{ event: "dg_diagram_created", props: { kind: "sequence" } }]);
    // Re-flushing unchanged files must not repeat the event.
    await sync.flush();
    expect(analytics.captured.filter((event) => event.event === "dg_diagram_created")).toHaveLength(1);
    // A later PUT save of an existing file never counts as a creation.
    analytics.captured.length = 0;
    sync.schedule({ "a.dg": "flow\n# more" });
    await sync.flush();
    expect(analytics.captured.some((event) => event.event === "dg_diagram_created")).toBe(false);
    sync.dispose();
  });

  it("does not fire a creation event when the kind is unknown, and still tracks the save", async () => {
    const calls = fakeServer((call) => (call.method === "POST" ? json(diagram(String(call.body!.name), "new-id"), 201) : json(diagram("a.dg", "a-id", 2))));
    const sync = new CloudSync(undefined, { diagrams: [diagram("a.dg", "a-id")], sources: { "a.dg": "flow" } }, () => undefined, vi.fn());
    sync.schedule({ "a.dg": "flow\n# edited", "draft.dg": "# only a comment, no header\n" });
    await sync.flush();
    expect(calls.some((call) => call.method === "POST" && call.body?.name === "draft.dg")).toBe(true);
    // The headerless draft is created and saved, but an unknown kind never
    // fires dg_diagram_created or joins the save event: only the known-kind
    // flow edit does.
    expect(analytics.captured.filter((event) => event.event === "dg_diagram_created")).toEqual([]);
    expect(analytics.captured).toEqual([{ event: "dg_diagram_saved", props: { kind: "flow" } }]);
    sync.dispose();
  });

  it("does not fire a creation event when the create fails, and records the failure reason", async () => {
    fakeServer(() => json({ error: "Daily new diagram allowance exhausted" }, 402));
    const sync = new CloudSync(undefined, { diagrams: [], sources: {} }, () => undefined, vi.fn());
    sync.schedule({ "new.dg": "flow\n" });
    await sync.flush();
    expect(analytics.captured.some((event) => event.event === "dg_diagram_created")).toBe(false);
    expect(analytics.captured.some((event) => event.event === "dg_diagram_save_failed" && event.props?.reason === "allowance")).toBe(true);
    expect(sync.idOf("new.dg")).toBeUndefined();
    sync.dispose();
  });
});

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

describe("cloud sync disposal", () => {
  it("cancels scheduled saves when leaving the editor", async () => {
    vi.useFakeTimers();
    try {
      const calls = fakeServer(() => json(diagram("a.dg", "a-id")));
      const state = vi.fn();
      const sync = new CloudSync(undefined, { diagrams: [], sources: {} }, state, vi.fn());
      sync.schedule({ "a.dg": "flow" });
      sync.dispose();
      await vi.runAllTimersAsync();
      await sync.flush();
      expect(calls).toHaveLength(0);
      expect(state).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it("ignores late answers and never sends later writes under a changed session", async () => {
    let reply!: (value: Response) => void;
    const fetcher = vi.fn((_path: string, _init: RequestInit) => new Promise<Response>((resolve) => { reply = resolve; }));
    vi.stubGlobal("fetch", fetcher);
    const state = vi.fn();
    const sync = new CloudSync(undefined, { diagrams: [], sources: {} }, state, vi.fn());
    sync.schedule({ "a.dg": "flow", "b.dg": "flow" });
    const running = sync.flush();
    sync.dispose();
    expect(fetcher.mock.calls[0]![1].signal!.aborted).toBe(true);
    reply(json(diagram("a.dg", "a-id")));
    await running;
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(sync.idOf("a.dg")).toBeUndefined();
    expect(state).toHaveBeenCalledTimes(1);
  });
});

describe("cloud sync does not replay unsafe writes", () => {
  it.each([401, 403])("stops retries on %i", async (status) => {
    vi.useFakeTimers();
    try {
      const calls = fakeServer(() => json({error:"not permitted"}, status));
      const sync = new CloudSync(undefined, {diagrams:[diagram("a.dg","a-id")],sources:{"a.dg":"flow"}}, vi.fn(), vi.fn());
      sync.schedule({"a.dg":"flow\n# changed"});
      await sync.flush();
      await vi.advanceTimersByTimeAsync(30_000);
      await sync.flush(); // visibility changes must not replay a rejected write either
      expect(calls).toHaveLength(1);
      sync.dispose();
    } finally {vi.useRealTimers();}
  });
  it("does not replay a create whose response was lost", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn(async () => {throw new TypeError("response lost");});
      vi.stubGlobal("fetch", fetcher);
      const sync = new CloudSync(undefined,{diagrams:[],sources:{}},vi.fn(),vi.fn());
      sync.schedule({"new.dg":"flow"});
      await sync.flush();
      await vi.advanceTimersByTimeAsync(30_000);
      await sync.flush();
      expect(fetcher).toHaveBeenCalledTimes(1);
      sync.dispose();
    } finally {vi.useRealTimers();}
  });
});


it("serializes simultaneous flush requests behind a pending save", async () => {
  let release!: (value: Response) => void;
  let version = 1;
  const fetcher = vi.fn(async () => {
    version += 1;
    if (version === 2) return new Promise<Response>((resolve) => { release = resolve; });
    return json(diagram("a.dg", "a-id", version));
  });
  vi.stubGlobal("fetch", fetcher);
  const sync = new CloudSync(undefined,{diagrams:[diagram("a.dg","a-id")],sources:{"a.dg":"flow"}},vi.fn(),vi.fn());
  sync.schedule({"a.dg":"flow\n# first"});
  const first = sync.flush();
  sync.schedule({"a.dg":"flow\n# latest"});
  const second = sync.flush();
  const third = sync.flush();
  release(json(diagram("a.dg","a-id",2)));
  await Promise.all([first,second,third]);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(sync.isSaved({"a.dg":"flow\n# latest"})).toBe(true);
  sync.dispose();
});

it("never replaces unsaved text by renaming after a rejected save",async()=>{
 const calls=fakeServer(()=>json({error:"Daily saved edit allowance exhausted"},429));
 const sync=new CloudSync(undefined,{diagrams:[diagram("old.dg","id")],sources:{"old.dg":"flow"}},vi.fn(),vi.fn());
 sync.schedule({"old.dg":'flow "UNSAVED"'});
 await expect(sync.rename("old.dg","new.dg")).rejects.toThrow(/latest changes are not saved/);
 expect(calls.map(call=>call.method)).toEqual(["PUT"]);
 expect(sync.isSaved({"old.dg":'flow "UNSAVED"'})).toBe(false);
 sync.dispose();
});
it("passes the last acknowledged revision with every changed save",async()=>{
 let revision="r1";
 const calls=fakeServer(()=>json({...diagram("x.dg","id",2),revision:revision="r2"}));
 const sync=new CloudSync(undefined,{diagrams:[{...diagram("x.dg","id",2),revision}],sources:{"x.dg":"flow"}},vi.fn(),vi.fn());
 sync.schedule({"x.dg":'flow "one"'});await sync.flush();
 sync.schedule({"x.dg":'flow "two"'});await sync.flush();
 expect(calls.map(call=>call.body?.revision)).toEqual(["r1","r2"]);
 sync.dispose();
});
