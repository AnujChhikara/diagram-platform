import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EXIT_OK, EXIT_PROBLEMS, EXIT_USAGE, run } from "../src/cli.ts";

const BIN = resolve(fileURLToPath(new URL("../../../bin/dg", import.meta.url)));

function folder(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "dg-cli-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, name, ".."), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

async function dg(cwd: string, ...args: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run(args, { cwd, out: (text) => (out += text), err: (text) => (err += text), stdin: () => "sequenceDiagram\n  a->>b: hi" });
  return { code, out, err };
}

const MODEL = 'model m\n\nservice api "API"\nstore db "DB"\n\napi -> db "SQL"\n';
const VIEW = 'sequence "Read"\nuse ./system.dg\n\napi -> db: SELECT\n';

describe("dg presets", () => {
  it("lists destination-aware presets", async () => {
    const result = await dg(".", "presets");
    expect(result.out).toContain("google-docs");
    expect(result.out).toContain("github-readme-dark");
    expect(result.out).toContain("a4-portrait");
    expect(result.out).toContain("slides-16-9");
  });
});

describe("dg render and export", () => {
  it("renders an SVG next to the file, resolving use from disk", async () => {
    const root = folder({ "system.dg": MODEL, "docs/../read.dg": VIEW });
    const result = await dg(root, "render", "read.dg");
    expect(result.code).toBe(EXIT_OK);
    expect(readFileSync(join(root, "read.svg"), "utf8")).toContain(">DB</tspan>");
    expect(result.err).toContain("wrote read.svg");
  });

  it("picks PNG from the output extension", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    await dg(root, "render", "a.dg", "-o", "a.png", "--theme", "dark");
    expect(readFileSync(join(root, "a.png")).subarray(1, 4).toString()).toBe("PNG");
  });

  it("exports Mermaid and JSON to stdout", async () => {
    const root = folder({ "a.dg": 'flow\nstep a "A"\na -> b "go"' });
    const mermaid = await dg(root, "export", "a.dg", "--format", "mermaid", "-o", "-");
    expect(mermaid.out).toBe('flowchart TD\n  a["A"]\n  b["b"]\n  a -->|"go"| b\n');
    const json = await dg(root, "export", "a.dg", "-f", "json", "-o", "-");
    expect(JSON.parse(json.out).kind).toBe("flow");
  });

  it("exports a Google Docs PNG", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    await dg(root, "export", "a.dg", "--format", "docs");
    expect(existsSync(join(root, "a.docs.png"))).toBe(true);
  });

  it("reports errors and writes nothing", async () => {
    const root = folder({ "bad.dg": "flow\nsetp a" });
    const result = await dg(root, "render", "bad.dg");
    expect(result.code).toBe(EXIT_PROBLEMS);
    expect(result.err).toContain('bad.dg:2:1 E102 unknown statement "setp"; did you mean "step"?');
    expect(existsSync(join(root, "bad.svg"))).toBe(false);
  });
});

describe("destination presets", () => {
  it("exports a GitHub README dark SVG with a transparent background", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    await dg(root, "export", "a.dg", "--preset", "github-readme-dark", "-o", "github.svg");
    const svg = readFileSync(join(root, "github.svg"), "utf8");
    expect(svg).toContain('prefers-color-scheme');
    expect(svg).not.toContain('<rect class="bg"');
  });

  it("exports an A4 portrait PDF with the right page size", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    await dg(root, "export", "a.dg", "--preset", "a4-portrait", "-f", "pdf", "-o", "a4.pdf");
    const pdf = readFileSync(join(root, "a4.pdf"), "utf8");
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf).toContain("/MediaBox [0 0 595.5 842.25]");
  });

  it("exports a Slides 16:9 PNG", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    await dg(root, "export", "a.dg", "--preset", "slides-16-9", "-f", "png", "-o", "slides.png");
    expect(readFileSync(join(root, "slides.png")).subarray(1, 4).toString()).toBe("PNG");
  });

  it("rejects unsupported host+format pairs with a clear reason", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    const result = await dg(root, "export", "a.dg", "--preset", "google-docs", "-f", "svg");
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.err).toContain("svg is not supported by the Google Docs page width preset");
  });

  it("rejects --transparent for presets without transparency as a usage error", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    const docs = await dg(root, "export", "a.dg", "--format", "docs", "--transparent");
    expect(docs.code).toBe(EXIT_USAGE);
    expect(docs.err).toContain("the Google Docs page width preset does not support transparent output");
    const print = await dg(root, "export", "a.dg", "--preset", "a4-portrait", "-f", "pdf", "-o", "a4.pdf", "--transparent");
    expect(print.code).toBe(EXIT_USAGE);
    expect(print.err).toContain("the A4 portrait preset does not support transparent output");
    expect(existsSync(join(root, "a.docs.png"))).toBe(false);
    expect(existsSync(join(root, "a4.pdf"))).toBe(false);
  });

  it("keeps --transparent working for presets that support it", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    const result = await dg(root, "export", "a.dg", "--preset", "slides-16-9", "-f", "png", "-o", "slides.png", "--transparent");
    expect(result.code).toBe(EXIT_OK);
    expect(readFileSync(join(root, "slides.png")).subarray(1, 4).toString()).toBe("PNG");
  });

  it("warns when the cloud raster budget forces a downscale", async () => {
    const root = folder({ "a.dg": "flow\n" + Array.from({ length: 30 }, (_, i) => `step n${i} "Node ${i}"`).join("\n") });
    const result = await dg(root, "export", "a.dg", "--preset", "slides-16-9", "-f", "png", "--scale", "6");
    expect(result.err).toContain("cloud raster limit");
  });
});

describe("PDF, JPEG and embedded source", () => {
  it("picks PDF and JPEG from the output extension", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    await dg(root, "render", "a.dg", "-o", "a.pdf");
    await dg(root, "render", "a.dg", "-o", "a.jpg");
    expect(readFileSync(join(root, "a.pdf")).subarray(0, 5).toString()).toBe("%PDF-");
    expect([...readFileSync(join(root, "a.jpg")).subarray(0, 2)]).toEqual([0xff, 0xd8]);
  });

  it("embeds the source unless --no-source, and dg source gets it back with used files", async () => {
    const root = folder({ "system.dg": MODEL, "read.dg": VIEW });
    await dg(root, "render", "read.dg");
    await dg(root, "export", "read.dg", "-f", "png");
    await dg(root, "render", "read.dg", "-o", "plain.svg", "--no-source");
    expect(readFileSync(join(root, "plain.svg"), "utf8")).not.toContain("dg-source");
    const printed = await dg(root, "source", "read.png");
    expect(printed.out).toBe(VIEW);
    expect(printed.err).toContain("also uses system.dg");
    await dg(root, "source", "read.svg", "-o", "back");
    expect(readFileSync(join(root, "back", "system.dg"), "utf8")).toBe(MODEL);
    expect((await dg(root, "source", "plain.svg")).code).toBe(EXIT_PROBLEMS);
  });

  it("embeds fonts in SVGs unless --no-fonts, and check accepts either", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    await dg(root, "render", "a.dg");
    expect(readFileSync(join(root, "a.svg"), "utf8")).toContain("@font-face");
    expect((await dg(root, "check")).code).toBe(EXIT_OK);
    await dg(root, "render", "a.dg", "--no-fonts", "--no-source");
    expect(readFileSync(join(root, "a.svg"), "utf8")).not.toContain("@font-face");
    expect((await dg(root, "check")).code).toBe(EXIT_OK);
  });
});

describe("dg fmt", () => {
  it("rewrites files into canonical form and reports them", async () => {
    const root = folder({ "a.dg": "flow\na->b: yes", "nested/b.dg": "flow\n\nstep b\n" });
    const result = await dg(root, "fmt");
    expect(result.out).toBe("formatted a.dg\n");
    expect(readFileSync(join(root, "a.dg"), "utf8")).toBe('flow\n\na -> b "yes"\n');
  });

  it("only reports with --check", async () => {
    const root = folder({ "a.dg": "flow\na->b" });
    const result = await dg(root, "fmt", "--check");
    expect(result.code).toBe(EXIT_PROBLEMS);
    expect(result.out).toBe("would reformat a.dg\n");
    expect(readFileSync(join(root, "a.dg"), "utf8")).toBe("flow\na->b");
  });
});

describe("dg validate", () => {
  it("prints errors with positions and fixes", async () => {
    const root = folder({ "ok.dg": "flow\na -> b", "bad.dg": "sequence\nuse ./system.dg\napi -> dbb: x", "system.dg": MODEL });
    const result = await dg(root, "validate");
    expect(result.code).toBe(EXIT_PROBLEMS);
    expect(result.out).toBe('bad.dg:3:8 E104 unknown node "dbb"; did you mean "db"?\n');
    expect(result.err).toBe("3 files checked, 1 with errors\n");
  });

  it("prints JSON for agents and CI", async () => {
    const root = folder({ "bad.dg": "flow\nsetp a" });
    const result = await dg(root, "validate", "--json");
    const [entry] = JSON.parse(result.out) as { file: string; ok: boolean; diagnostics: { code: string; fix: { text: string } }[] }[];
    expect(entry).toMatchObject({ file: "bad.dg", ok: false, diagnostics: [{ code: "E102", fix: { text: "step" } }] });
  });
});

describe("dg check", () => {
  it("passes when committed SVGs match, fails when stale, and fixes with --write", async () => {
    const root = folder({ "a.dg": "flow\na -> b", "lonely.dg": "flow\nx -> y" });
    await dg(root, "render", "a.dg");
    expect((await dg(root, "check")).code).toBe(EXIT_OK);
    writeFileSync(join(root, "a.dg"), "flow\na -> c");
    const stale = await dg(root, "check");
    expect(stale.code).toBe(EXIT_PROBLEMS);
    expect(stale.out).toContain("stale a.svg");
    expect(stale.err).toBe("1 rendered diagram checked\n");
    expect((await dg(root, "check", "--write")).out).toBe("updated a.svg\n");
    expect((await dg(root, "check")).code).toBe(EXIT_OK);
  });
});

describe("dg import, kinds and reference", () => {
  it("imports Mermaid from a file or stdin", async () => {
    const root = folder({ "flow.mmd": "graph TD\n  A[Start] --> B\n  style A fill:#f00" });
    const result = await dg(root, "import", "flow.mmd");
    expect(readFileSync(join(root, "flow.dg"), "utf8")).toBe('flow\ndirection down\n\nstep A "Start"\nstep B\n\nA -> B\n');
    expect(result.err).toContain("note: line 3: styling");
    expect((await dg(root, "import", "-")).out).toBe("sequence\n\na -> b: hi\n");
  });

  it("imports PlantUML, draw.io and D2 by extension, flag or content", async () => {
    const root = folder({
      "flow.puml": "@startuml\nstart\n:Pay;\nstop\n@enduml",
      "shop.d2": "api -> db: SQL\ndb.shape: cylinder",
      "page.drawio": '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>',
      "plain.txt": "a -> b",
    });
    await dg(root, "import", "flow.puml");
    expect(readFileSync(join(root, "flow.dg"), "utf8")).toContain('step step1 "Pay"');
    await dg(root, "import", "shop.d2");
    expect(readFileSync(join(root, "shop.dg"), "utf8")).toContain("store db");
    await dg(root, "import", "page.drawio");
    expect(readFileSync(join(root, "page.dg"), "utf8")).toContain("pin A 0 0");
    expect((await dg(root, "import", "plain.txt", "-f", "d2", "-o", "-")).out).toBe("architecture\n\nservice a\nservice b\n\na -> b\n");
    expect((await dg(root, "import", "plain.txt", "-f", "visio")).code).toBe(EXIT_USAGE);
  });

  it("lists kinds and prints one kind's reference", async () => {
    expect((await dg(".", "kinds")).out).toContain("swimlane      Swimlane flow");
    expect((await dg(".", "reference", "gantt")).out).toContain("## Project plan: gantt");
    expect((await dg(".", "reference", "nope")).code).toBe(EXIT_USAGE);
    expect((await dg(".", "icons", "aws", "queue")).out).toBe("aws-sqs                  Amazon SQS\n");
    expect((await dg(".", "icons", "zzz")).code).toBe(EXIT_PROBLEMS);
  });
});

describe("dg quality", () => {
  it("reports a clean diagram as ok", async () => {
    const root = folder({ "ok.dg": "flow\na -> b" });
    const ok = await dg(root, "quality", "ok.dg");
    expect(ok.code).toBe(EXIT_OK);
    expect(ok.out).toContain("score");
  });

  it("reports a low-contrast diagram as problems", async () => {
    const root = folder({
      "bad.dg": `flow
a -> b

colors {
  background "#ffffff"
  text "#eeeeee"
}
`,
    });
    const bad = await dg(root, "quality", "bad.dg");
    expect(bad.code).toBe(EXIT_PROBLEMS);
    expect(bad.out).toContain("error");
    expect(bad.out).toContain("contrast");
  });

  it("outputs JSON with findings", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    const result = await dg(root, "quality", "a.dg", "--json");
    expect(result.code).toBe(EXIT_OK);
    const parsed = JSON.parse(result.out) as { ok: boolean; score: number; findings: unknown[]; summary: { errors: number } };
    expect(parsed.ok).toBe(true);
    expect(typeof parsed.score).toBe("number");
    expect(parsed.summary.errors).toBe(0);
  });

  it("rejects invalid quality targets and themes", async () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    expect((await dg(root, "quality", "a.dg", "--target", "poster")).code).toBe(EXIT_USAGE);
    expect((await dg(root, "quality", "a.dg", "--theme", "neon")).code).toBe(EXIT_USAGE);
  });
});

describe("usage", () => {
  it("explains bad usage with exit code 2", async () => {
    expect((await dg(".", "launch")).code).toBe(EXIT_USAGE);
    expect((await dg(".", "export", "a.dg")).err).toContain("needs --format");
    expect((await dg(".", "render", "--bogus")).code).toBe(EXIT_USAGE);
    expect((await dg(".")).out).toContain("Usage");
  });

  it("runs as a real command through bin/dg", () => {
    const root = folder({ "a.dg": "flow\na -> b" });
    const out = execFileSync(BIN, ["export", "a.dg", "-f", "mermaid", "-o", "-"], { cwd: root, encoding: "utf8" });
    expect(out).toContain("flowchart TD");
  });
});
