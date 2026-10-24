import { afterEach, expect, it, vi } from "vitest";
import { CloudError } from "../src/shared/cloud.ts";
import { optimizeDraft, optimizeSavedDiagram } from "../src/shared/optimize-api.ts";
import { fetchSession } from "../src/shared/session.ts";

afterEach(() => vi.unstubAllGlobals());

const proposal = {
  ok: true,
  compiled: true,
  applied: false,
  saved: false,
  outcome: "proposal",
  preset: { id: "google-docs", name: "Google Docs", destination: "docs" },
  currentSource: { qualityOk: false, severeErrors: 1, collisionOrClippingErrors: 0, warnings: 0 },
  proposal: { available: true, direction: "down", after: { qualityOk: true, severeErrors: 0, collisionOrClippingErrors: 0, warnings: 0 } },
  optimization: { presetId: "google-docs", chosenDirection: "down", changed: true, recommendations: [] },
  diagnostics: [],
};

it("returns the typed proposal and the 422 compile failure as data", async () => {
  const fetcher = vi.fn(async () => Response.json(proposal, { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  const result = await optimizeDraft({ "a.dg": "flow" }, "a.dg");
  expect(result).toMatchObject({ ok: true, applied: false, saved: false, proposal: { direction: "down" } });
  expect(fetcher).toHaveBeenCalledWith("/api/optimize", expect.objectContaining({ method: "POST", body: JSON.stringify({ files: { "a.dg": "flow" }, entry: "a.dg", preset: "google-docs" }) }));

  vi.stubGlobal("fetch", async () => Response.json({ ok: false, applied: false, saved: false, compiled: false, diagnostics: [{ severity: "error", message: "bad" }] }, { status: 422 }));
  expect(await optimizeDraft({ "a.dg": "setp" }, "a.dg")).toMatchObject({ ok: false, compiled: false, diagnostics: [{ message: "bad" }] });
});

it("sends the expected revision to the saved diagram route", async () => {
  const fetcher = vi.fn(async () => Response.json({ ...proposal, baseRevision: "rev-1", version: 3, dependencyDigest: "digest" }));
  vi.stubGlobal("fetch", fetcher);
  const result = await optimizeSavedDiagram("00000000-0000-4000-8000-000000000000", "rev-1");
  expect(result).toMatchObject({ baseRevision: "rev-1", version: 3, dependencyDigest: "digest", applied: false });
  expect(fetcher).toHaveBeenCalledWith("/api/v1/diagrams/00000000-0000-4000-8000-000000000000/optimize", expect.objectContaining({ body: JSON.stringify({ expectedRevision: "rev-1", preset: "google-docs" }) }));
});

it("throws the server's message for every other status", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ error: "this diagram changed somewhere else" }, { status: 409 }));
  await expect(optimizeSavedDiagram("id", "stale")).rejects.toMatchObject({ status: 409, message: "this diagram changed somewhere else" });
  vi.stubGlobal("fetch", async () => Response.json({ error: "not found" }, { status: 404 }));
  await expect(optimizeDraft({}, "a.dg")).rejects.toBeInstanceOf(CloudError);
});

it("reads the layout optimizer capability from the session without changing local mode", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ cloud: true, user: null, google: false, layoutOptimizer: true }));
  expect(await fetchSession()).toMatchObject({ kind: "cloud", layoutOptimizer: true });
  vi.stubGlobal("fetch", async () => Response.json({ cloud: true, user: null, google: false, layoutOptimizer: "yes" }));
  expect(await fetchSession()).not.toHaveProperty("layoutOptimizer");
  vi.stubGlobal("fetch", async () => Response.json({ cloud: false, user: null, google: false, layoutOptimizer: true }));
  expect((await fetchSession()).kind).toBe("local");
});
