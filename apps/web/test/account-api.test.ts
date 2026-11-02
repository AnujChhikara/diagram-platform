import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchAccount } from "../src/shared/account-api.ts";
const snapshot = {
  user: { id: "a", email: "a@example.test", name: "Ada", avatarUrl: null },
  plan: { id: "free", name: "Free" },
  usage: { day: "2026-10-23", resetAt: Date.UTC(2026, 9, 24), newDiagrams: { used: 3, limit: 20, remaining: 17 }, savedEdits: { used: 42, limit: 1000, remaining: 958 } },
  storage: { diagrams: 5, sourceBytes: 2048, diagramLimit: 200, sourceBytesPerDiagramLimit: 262144 },
};
afterEach(() => vi.unstubAllGlobals());
describe("account transport", () => {
  it("uses the authenticated endpoint and forwards cancellation", async () => {
    const fetcher = vi.fn(async () => Response.json(snapshot)); vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    expect(await fetchAccount(controller.signal)).toEqual(snapshot);
    expect(fetcher).toHaveBeenCalledWith("/api/account", expect.objectContaining({ credentials: "same-origin", signal: controller.signal }));
  });
  it.each([{}, { ...snapshot, usage: undefined }, { ...snapshot, user: { ...snapshot.user, id: "" } }, { ...snapshot, usage: { ...snapshot.usage, savedEdits: { used: 1, limit: 1000, remaining: 1000 } } }, { ...snapshot, storage: { ...snapshot.storage, sourceBytes: -1 } }, { ...snapshot, usage: { ...snapshot.usage, resetAt: "tomorrow" } }])("rejects malformed snapshots instead of filling in zeroes", async (body) => {
    vi.stubGlobal("fetch", async () => Response.json(body));
    await expect(fetchAccount()).rejects.toThrow(/unreadable account/i);
  });
  it.each([null, -1, "16777216", Number.MAX_SAFE_INTEGER + 1])("rejects invalid total storage caps when supplied", async (limit) => {
    vi.stubGlobal("fetch", async () => Response.json({ ...snapshot, storage: { ...snapshot.storage, sourceBytesLimit: limit } }));
    await expect(fetchAccount()).rejects.toThrow(/unreadable account/i);
  });
  it("accepts the server's unlimited admin allowance", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ ...snapshot, usage: { ...snapshot.usage, unlimited: true } }));
    expect((await fetchAccount()).usage.unlimited).toBe(true);
  });
  it("keeps status information on API errors", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "Sign in again" }, { status: 401 }));
    await expect(fetchAccount()).rejects.toMatchObject({ message: "Sign in again", status: 401 });
  });
});
