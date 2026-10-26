import { describe, expect, it, vi } from "vitest";
import { MAX_BODY_BYTES, readJson } from "../src/http.ts";
// The engine module imports @resvg/resvg-wasm/index_bg.wasm, which vitest cannot resolve;
// mock it before the worker import so loading src/index.ts never touches the wasm.
vi.mock("../src/engine.ts", () => ({
  renderPresetFile: vi.fn(),
  renderRaster: vi.fn(),
  svgFor: vi.fn(),
  thumbnailFor: vi.fn(),
  lightSvgFor: vi.fn(),
  themeSvgFor: vi.fn(),
  viewerPng: vi.fn(),
}));
import worker from "../src/index.ts";
import { compile } from "@dg/core/portable";
import type { Env } from "../src/env.ts";

describe("bounded request bodies", () => {
  it("counts encoded bytes, not JavaScript characters", async () => {
    const text = JSON.stringify({source:"é".repeat(MAX_BODY_BYTES / 2)});
    await expect(readJson(new Request("https://diagrams.test/api/render",{method:"POST",body:text})).then(() => undefined)).rejects.toMatchObject({status:413});
  });
  it("stops chunked bodies before buffering all incoming data", async () => {
    let pulls = 0;
    let cancelled = false;
    const body = new ReadableStream({
      pull(controller) {pulls++;controller.enqueue(new Uint8Array(1024*1024));if(pulls===50)controller.close();},
      cancel() { cancelled=true; },
    });
    const request = new Request("https://diagrams.test/api/render",{method:"POST",body,duplex:"half"} as RequestInit);
    await expect(readJson(request)).rejects.toMatchObject({status:413});
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThan(8);
  });
  it("accepts a small JSON body without a declared length", async () => {
    expect(await readJson(new Request("https://diagrams.test/api/render",{method:"POST",body:'{"ok":true}'}))).toEqual({ok:true});
  });
});

describe("render route limits the compiled graph", () => {
  // Same fixture shape as test/client-render-integration.test.ts: 100 nodes, 99 chain edges + 21 skip edges = 120.
  function bigFixture() {
    const lines = ["flow"];
    for (let i = 0; i < 100; i++) lines.push(`step n${i} "Node ${i}"`);
    for (let i = 0; i < 99; i++) lines.push(`n${i} -> n${i + 1}`);
    for (let i = 0; i < 21; i++) lines.push(`n${i} -> n${i + 2}`);
    return lines.join("\n");
  }
  const env = {
    API_RATE_LIMITER: { limit: async () => ({ success: true }) },
    APP_URL: "https://diagrams.test",
  } as unknown as Env;
  const post = (source: string) =>
    worker.fetch(new Request("https://diagrams.test/api/render", { method: "POST", body: JSON.stringify({ files: { "big.dg": source }, entry: "big.dg" }) }), env);

  it("rejects the 100-node 120-edge fixture graph before layout", async () => {
    // The route limit is computed on compiled.doc plus compiled.used, so assert the
    // fixture's entry graph (and that no files are imported) here.
    const compiled = compile({ "big.dg": bigFixture() }, "big.dg");
    expect(compiled.doc.nodes).toHaveLength(100);
    expect(compiled.doc.edges).toHaveLength(120);
    expect(compiled.used.nodes).toHaveLength(0);
    expect(compiled.used.edges).toHaveLength(0);
    const response = await post(bigFixture());
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "render input too large: maximum 40 nodes and 48 edges" });
  });

  it("keeps rendering a small two-node diagram", async () => {
    const response = await post('flow\nstep a "A"\nstep b "B"\na -> b');
    expect(response.status).toBe(200);
    expect(((await response.json()) as { ok?: boolean }).ok).toBe(true);
  });
});
