import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FONT_FILES, fontBytes, measureText, provideFonts } from "@dg/fonts";
import { renderDiagram } from "../src/shared/api.ts";

const moduleUrl = new URL("../../../packages/fonts/src/index.ts", import.meta.url).href;

describe("node and cloud font paths", () => {
  it("resolves font files on disk without node:url at import time", () => {
    for (const path of Object.values(FONT_FILES)) {
      // FONT_FILES is read by pdfkit/resvg in Node and must remain a real path.
      expect(statSync(path).isFile(), path).toBe(true);
      expect(path).not.toMatch(/^file:/);
    }
  });

  it("measures text from raw font bytes via provideFonts", () => {
    provideFonts({ regular: readFile("Inter-Regular.ttf"), semibold: readFile("Inter-SemiBold.ttf") });
    expect(measureText("aaa", 16, "regular")).toBeGreaterThan(0);
    expect(measureText("aaa", 16, "semibold")).toBeGreaterThan(0);
    expect(fontBytes("regular").byteLength).toBeGreaterThan(0);
  });
});

describe("browser font provisioning", () => {
  // Worker bundles start with an import.meta.url that can't be used as a URL base.
  // Importing @dg/fonts must not resolve font paths until Node/Cloud asks for them.
  it("imports @dg/fonts when import.meta.url cannot be a URL base", () => {
    const dir = mkdtempSync(join(tmpdir(), "dg-fonts-loader-"));
    const loader = join(dir, "loader.mjs");
    writeFileSync(
      loader,
      `
      export async function load(url, context, nextLoad) {
        const result = await nextLoad(url, context);
        if (url.endsWith("/packages/fonts/src/index.ts")) {
          return { ...result, source: String(result.source).replaceAll("import.meta.url", "undefined") };
        }
        return result;
      }
      `,
    );
    try {
      const script = `
        const { measureText } = await import(${JSON.stringify(moduleUrl)});
        if (typeof measureText !== "function") throw new Error("module did not load");
        console.log("ok");
      `;
      const output = execFileSync(
        process.execPath,
        ["--no-warnings", "--experimental-loader", loader, "--input-type=module", "--eval", script],
        { encoding: "utf8" },
      );
      expect(output.trim()).toBe("ok");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Emulates a browser runtime: no process.getBuiltinModule ("node:fs"/"node:url"
  // unavailable), and no @dg/api render measuring text before provideFonts() runs.
  it("imports @dg/fonts without Node builtins and measures only after provideFonts", () => {
    const script = `
      globalThis.process = undefined;      // like a browser bundle with builtins externalized
      const { provideFonts, measureText, fontBytes } = await import(${JSON.stringify(moduleUrl)});
      let failure;
      try { measureText("abc", 12); } catch (error) { failure = error; }
      if (!(failure instanceof Error)) throw new Error("measuring before provideFonts must fail without Node fs");
      if (failure instanceof TypeError || /fileURLToPath/.test(failure.message)) {
        throw new Error("the legacy node:url failure leaked into the browser path: " + failure.message);
      }
      const bytes = new ArrayBuffer(1024);
      provideFonts({ regular: bytes, semibold: bytes });
      if (fontBytes("regular") !== bytes) throw new Error("provided font bytes ignored");
      console.log("ok");
    `;
    const output = execFileSync(process.execPath, ["--input-type=module", "--eval", script], { encoding: "utf8" });
    expect(output.trim()).toBe("ok");
  });

  it("renders locally without browser font provisioning when window is absent", async () => {
    const result = await renderDiagram({ 'probe.dg': 'flow "Font probe"\na -> b\n' }, "probe.dg", "light");
    expect(result.ok).toBe(true);
  });
});

function readFile(name: string): ArrayBuffer {
  const buffer = readFileSync(new URL(`../../../packages/fonts/files/${name}`, import.meta.url));
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}
