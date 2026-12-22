import { afterEach, expect, it, vi } from "vitest";
import { optimizeDraft, optimizeLocal } from "../src/shared/optimize-api.ts";

afterEach(() => vi.unstubAllGlobals());

const WIDE_FLOW = [
  'flow "Wide"',
  "direction right",
  'step a "First step"',
  'step b "Second step"',
  'step c "Third step"',
  'step d "Fourth step"',
  'step e "Fifth step"',
  'step f "Sixth step"',
  'a -> b "next"',
  'b -> c "next"',
  'c -> d "next"',
  'd -> e "next"',
  'e -> f "done"',
].join("\n");

it("runs real local optimization without calling fetch", async () => {
  const fetcher = vi.fn(async () => {
    throw new Error("unexpected network call");
  });
  vi.stubGlobal("fetch", fetcher);

  expect(optimizeDraft).toBe(optimizeLocal);
  const result = await optimizeLocal({ "wide.dg": WIDE_FLOW }, "wide.dg", "google-docs");
  expect(fetcher).not.toHaveBeenCalled();

  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.compiled).toBe(true);
  expect(result.applied).toBe(false);
  expect(result.saved).toBe(false);
  expect(result.preset.id).toBe("google-docs");
  expect(result.optimization.presetId).toBe("google-docs");
  expect(result.outcome).toBe(result.optimization.changed ? "proposal" : "no-proposal");
  expect(result.proposal.available).toBe(result.optimization.changed);
  expect(result.proposal.direction).toBe(result.optimization.chosenDirection);
  expect(typeof result.currentSource.qualityOk).toBe("boolean");
  expect(result.optimization.before.content.width).toBeGreaterThan(0);
  expect(result.optimization.after.content.width).toBeGreaterThan(0);
  expect(Array.isArray(result.optimization.recommendations)).toBe(true);
  expect(Array.isArray(result.diagnostics)).toBe(true);
});

it("returns typed compile failures locally for invalid diagram syntax", async () => {
  const fetcher = vi.fn(async () => {
    throw new Error("unexpected network call");
  });
  vi.stubGlobal("fetch", fetcher);

  const result = await optimizeDraft({ "bad.dg": 'flow "Bad"\nsetp x "oops"\n' }, "bad.dg");
  expect(fetcher).not.toHaveBeenCalled();
  expect(result.ok).toBe(false);
  expect(result.compiled).toBe(false);
  expect(result.applied).toBe(false);
  expect(result.saved).toBe(false);
  expect(result.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
});

it("rejects unknown presets and respects already-aborted signals without network calls", async () => {
  const fetcher = vi.fn(async () => {
    throw new Error("unexpected network call");
  });
  vi.stubGlobal("fetch", fetcher);

  await expect(optimizeLocal({ "a.dg": 'flow "A"\nstep a "A"\n' }, "a.dg", "does-not-exist")).rejects.toThrow(/preset/i);

  const controller = new AbortController();
  controller.abort();
  await expect(optimizeLocal({ "a.dg": 'flow "A"\nstep a "A"\n' }, "a.dg", "google-docs", controller.signal)).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(fetcher).not.toHaveBeenCalled();
});
