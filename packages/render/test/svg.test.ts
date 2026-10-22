import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { svgToPng } from "@dg/export";
import { layoutGraph, layoutSequence } from "@dg/layout";
import type { Node } from "@dg/model";
import { renderSvg } from "../src/index.ts";

const EXAMPLES = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples");

function placeOrderScene() {
  const used: Node[] = [];
  const { doc } = parse(readFileSync(join(EXAMPLES, "place-order.dg"), "utf8"), {
    resolve: (path) => {
      const model = parse(readFileSync(join(EXAMPLES, path), "utf8")).doc;
      used.push(...model.nodes);
      return model;
    },
  });
  return layoutSequence(doc, { nodes: used });
}

describe("svg renderer", () => {
  it("renders place-order.dg to a stable SVG", async () => {
    await expect(renderSvg(placeOrderScene())).toMatchFileSnapshot("__snapshots__/place-order.svg");
  });

  it("renders assign-ticket.dg and the full system model to stable SVGs", async () => {
    const admit = parse(readFileSync(join(EXAMPLES, "assign-ticket.dg"), "utf8")).doc;
    const system = parse(readFileSync(join(EXAMPLES, "system.dg"), "utf8")).doc;
    await expect(renderSvg(await layoutGraph(admit))).toMatchFileSnapshot("__snapshots__/assign-ticket.svg");
    await expect(renderSvg(await layoutGraph(system))).toMatchFileSnapshot("__snapshots__/system.svg");
  });

  it("switches colours with prefers-color-scheme only in the auto theme", () => {
    const scene = placeOrderScene();
    expect(renderSvg(scene)).toContain("@media (prefers-color-scheme: dark)");
    expect(renderSvg(scene, { theme: "light" })).not.toContain("@media");
    expect(renderSvg(scene, { theme: "dark" })).toContain("#0d1117");
  });

  it("escapes text and embeds metadata", () => {
    const { doc } = parse('sequence "a < b & c"\nx -> y: "quoted" <tag>');
    const svg = renderSvg(layoutSequence(doc), { metadata: "dg:source" });
    expect(svg).toContain("<title>a &lt; b &amp; c</title>");
    expect(svg).toContain("&quot;quoted&quot; &lt;tag&gt;");
    expect(svg).toContain('<metadata id="dg-source">dg:source</metadata>');
  });

  it("rasterises to a PNG at the requested scale", () => {
    const scene = placeOrderScene();
    const png = svgToPng(renderSvg(scene, { theme: "light" }), { scale: 3 });
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(scene.width * 3);
    expect(png.readUInt32BE(20)).toBe(scene.height * 3);
  });
});

describe("embedded fonts", () => {
  it("embeds a subset of each weight the diagram uses", () => {
    const doc = parse("sequence\na -> b: hi").doc;
    const plain = renderSvg(layoutSequence(doc));
    const embedded = renderSvg(layoutSequence(doc), { embedFonts: true });
    expect(plain).not.toContain("@font-face");
    expect(embedded).toContain('font-family="dg-inter, Inter');
    expect(embedded.match(/@font-face/g)).toHaveLength(2);
    expect(embedded.length - plain.length).toBeLessThan(12_000);
  });
});
