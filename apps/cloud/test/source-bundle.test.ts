import { describe, expect, it, vi } from "vitest";
import { dependencyFiles, RENDER_SOURCE_LIMIT } from "../src/source-bundle.ts";
import type { DiagramRow } from "../src/diagrams.ts";
import type { Env } from "../src/env.ts";
import { HttpError } from "../src/http.ts";

type Stored = { size: number; text: ReturnType<typeof vi.fn> };

function row(name: string, source_key: string): DiagramRow {
  return { id: `id-${name}`, name, space: "u:alice", user_id: "alice", version: 1, source_key, updated_at: 0 } as unknown as DiagramRow;
}

/** Metadata-driven fake: `size` is what R2 reports; `text` records whether a body was read. */
function fakeEnv(rows: DiagramRow[], objects: Record<string, Stored>): Env {
  return {
    DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: rows }) }) }) },
    BUCKET: { get: async (key: string) => (objects[key] ? { size: objects[key]!.size, text: objects[key]!.text } : null) },
  } as unknown as Env;
}

function stored(source: string, size = new TextEncoder().encode(source).length): Stored {
  return { size, text: vi.fn(async () => source) };
}

const MAIN = 'architecture "Main"\nuse ./big.dg\n';
const BIG = "model big\n";

describe("dependency loader byte budgets", () => {
  it("stops an optimizer-sized aggregate before reading the oversized import body", async () => {
    const main = stored(`${MAIN}# ${"x".repeat(100 * 1024)}\n`);
    const big = stored(BIG, 200 * 1024 + 1);
    const rows = [row("main.dg", "k-main"), row("big.dg", "k-big")];
    const env = fakeEnv(rows, { "k-main": main, "k-big": big });
    const limit = { bytes: 256 * 1024, message: "The diagram and its dependencies exceed the 256 KB optimizer budget." };
    const error = await dependencyFiles(env, rows[0]!, {}, limit).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 413, message: limit.message });
    expect(big.text).not.toHaveBeenCalled();
  });

  it("keeps the 4 MiB render budget for callers that pass no limit, without reading the oversized body", async () => {
    const main = stored(MAIN);
    const big = stored(BIG, 4 * 1024 * 1024);
    const rows = [row("main.dg", "k-main"), row("big.dg", "k-big")];
    const env = fakeEnv(rows, { "k-main": main, "k-big": big });
    await expect(dependencyFiles(env, rows[0]!)).rejects.toMatchObject({ status: 413, message: RENDER_SOURCE_LIMIT.message });
    expect(big.text).not.toHaveBeenCalled();
  });

  it("loads reachable dependencies unchanged when they fit the budget", async () => {
    const main = stored(MAIN);
    const big = stored(BIG);
    const rows = [row("main.dg", "k-main"), row("big.dg", "k-big")];
    const env = fakeEnv(rows, { "k-main": main, "k-big": big });
    expect(await dependencyFiles(env, rows[0]!, {}, { bytes: 256 * 1024, message: "over" })).toEqual({ "main.dg": MAIN, "big.dg": BIG });
  });
});
