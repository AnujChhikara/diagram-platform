import { execFileSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeSource } from "@dg/export/source";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EXIT_OK, EXIT_PROBLEMS, EXIT_USAGE, run } from "../src/cli.ts";

const reads = vi.hoisted(() => ({ paths: [] as string[], writes: [] as string[] }));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    openSync: (path: unknown, ...rest: unknown[]) => {
      reads.paths.push(String(path));
      return (actual.openSync as (...args: unknown[]) => number)(path, ...rest);
    },
    readFileSync: (path: unknown, ...rest: unknown[]) => {
      reads.paths.push(String(path));
      return (actual.readFileSync as (...args: unknown[]) => unknown)(path, ...rest);
    },
    // A FIFO write would block the process forever, so the spy records it and skips the real call.
    writeFileSync: (path: unknown, ...rest: unknown[]) => {
      reads.writes.push(String(path));
      if (actual.lstatSync(path as string, { throwIfNoEntry: false })?.isFIFO()) return;
      return (actual.writeFileSync as (...args: unknown[]) => unknown)(path, ...rest);
    },
  };
});

const MIB = 1024 * 1024;
const MODEL = 'model m\n\nservice api "API"\nstore db "DB"\n\napi -> db "SQL"\n';
const VIEW = 'sequence "Read"\nuse ./system.dg\n\napi -> db: SELECT\n';

async function dg(cwd: string, ...args: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run(args, { cwd, out: (text) => (out += text), err: (text) => (err += text), stdin: () => "" });
  return { code, out, err };
}

function svgWith(files: Record<string, string>): string {
  const entry = Object.keys(files)[0]!;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><metadata id="dg-source">${encodeSource({ entry, files })}</metadata></svg>`;
}

type Fixture = { root: string; work: string; victim: string; marker: string };

// `work` is the cwd and holds the output folder; `victim` is a sibling that must never change.
function fixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), "dg-source-safety-"));
  const work = join(root, "work");
  const victim = join(root, "victim");
  mkdirSync(work);
  mkdirSync(victim);
  const marker = join(victim, "marker.txt");
  writeFileSync(marker, "VICTIM");
  return { root, work, victim, marker };
}

function embedded(work: string, files: Record<string, string>, name = "f.svg"): string {
  writeFileSync(join(work, name), svgWith(files));
  return name;
}

beforeEach(() => {
  reads.paths.length = 0;
  reads.writes.length = 0;
});

describe("dg source restore", () => {
  it("prints the entry to stdout and restores nested files into a folder", async () => {
    const { work } = fixture();
    const file = embedded(work, { "sub/main.dg": VIEW, "sub/system.dg": MODEL });
    const printed = await dg(work, "source", file);
    expect(printed.code).toBe(EXIT_OK);
    expect(printed.out).toBe(VIEW);
    expect(printed.err).toContain("also uses sub/system.dg");

    const restored = await dg(work, "source", file, "-o", "out");
    expect(restored.code).toBe(EXIT_OK);
    expect(readFileSync(join(work, "out", "sub", "main.dg"), "utf8")).toBe(VIEW);
    expect(readFileSync(join(work, "out", "sub", "system.dg"), "utf8")).toBe(MODEL);
  });

  it("overwrites an existing regular file with the same name", async () => {
    const { work } = fixture();
    const file = embedded(work, { "a.dg": MODEL });
    mkdirSync(join(work, "out"));
    writeFileSync(join(work, "out", "a.dg"), "OLD");
    expect((await dg(work, "source", file, "-o", "out")).code).toBe(EXIT_OK);
    expect(readFileSync(join(work, "out", "a.dg"), "utf8")).toBe(MODEL);
  });
});

describe("dg source input limits", () => {
  it("recovers a file exactly at the 32 MiB limit", async () => {
    const { work } = fixture();
    const file = join(work, "exact.svg");
    writeFileSync(file, svgWith({ "a.dg": VIEW }));
    truncateSync(file, 32 * MIB);
    const result = await dg(work, "source", "exact.svg");
    expect(result.code).toBe(EXIT_OK);
    expect(result.out).toBe(VIEW);
  });

  it("refuses a file one byte over the limit without opening or reading it", async () => {
    const { work } = fixture();
    const file = join(work, "over.svg");
    writeFileSync(file, svgWith({ "a.dg": VIEW }));
    truncateSync(file, 32 * MIB + 1);
    const result = await dg(work, "source", "over.svg");
    expect(result.code).toBe(EXIT_PROBLEMS);
    expect(result.err).toMatch(/32 MiB/);
    expect(reads.paths).not.toContain(file);
  });

  it("refuses a folder without reading it", async () => {
    const { work } = fixture();
    mkdirSync(join(work, "folder.svg"));
    const result = await dg(work, "source", "folder.svg");
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.err).toMatch(/not a regular file/);
  });

  it("refuses a FIFO without blocking on it", async () => {
    const { work } = fixture();
    const fifo = join(work, "pipe.svg");
    execFileSync("mkfifo", [fifo]);
    const result = await dg(work, "source", "pipe.svg");
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.err).toMatch(/not a regular file/);
    expect(reads.paths).not.toContain(fifo);
  });
});

describe("dg source output safety", () => {
  it("refuses a traversal name at a later position before writing an earlier file", async () => {
    const { work, victim, marker } = fixture();
    const file = embedded(work, { "ok.dg": MODEL, "../escape.dg": "ESCAPE" });
    mkdirSync(join(work, "out"));
    writeFileSync(join(work, "out", "ok.dg"), "OLD");
    const result = await dg(work, "source", file, "-o", "out");
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.err).toContain("refusing to write ../escape.dg outside out");
    expect(readFileSync(join(work, "out", "ok.dg"), "utf8")).toBe("OLD");
    expect(existsSync(join(work, "escape.dg"))).toBe(false);
    expect(readFileSync(marker, "utf8")).toBe("VICTIM");
    expect(existsSync(join(victim, "escape.dg"))).toBe(false);
  });

  it("refuses an absolute name without writing anything", async () => {
    const { work, victim, marker } = fixture();
    const target = join(victim, "pwned.dg");
    const file = embedded(work, { "ok.dg": MODEL, [target]: "PWNED" });
    const result = await dg(work, "source", file, "-o", "out");
    expect(result.code).toBe(EXIT_USAGE);
    expect(existsSync(target)).toBe(false);
    expect(existsSync(join(work, "out", "ok.dg"))).toBe(false);
    expect(readFileSync(marker, "utf8")).toBe("VICTIM");
  });

  it.each([
    ["the same normalized path twice", ["n.dg", "./n.dg"]],
    ["a file and a folder with its name", ["a", "a/b.dg"]],
    ["a folder and a file with its name", ["a/b.dg", "a"]],
  ])("refuses %s before writing any file", async (_label, pair) => {
    const { work } = fixture();
    const files = Object.fromEntries([["ok.dg", MODEL], ...pair.map((name) => [name, VIEW] as const)]);
    const file = embedded(work, files);
    const result = await dg(work, "source", file, "-o", "out");
    expect(result.code).toBe(EXIT_USAGE);
    expect(existsSync(join(work, "out", "ok.dg"))).toBe(false);
  });

  it("refuses to write through a descendant directory symlink", async () => {
    const { work, victim } = fixture();
    mkdirSync(join(work, "out"));
    symlinkSync(victim, join(work, "out", "link"));
    const file = embedded(work, { "ok.dg": MODEL, "link/new.dg": "PWNED" });
    const result = await dg(work, "source", file, "-o", "out");
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.err).toMatch(/symbolic link/);
    expect(existsSync(join(victim, "new.dg"))).toBe(false);
    expect(existsSync(join(work, "out", "ok.dg"))).toBe(false);
  });

  it("refuses to overwrite a file reached through a final symlink, including a dangling one", async () => {
    const { work, victim, marker } = fixture();
    mkdirSync(join(work, "out"));
    symlinkSync(marker, join(work, "out", "a.dg"));
    const linked = embedded(work, { "a.dg": MODEL }, "linked.svg");
    expect((await dg(work, "source", linked, "-o", "out")).code).toBe(EXIT_USAGE);
    expect(readFileSync(marker, "utf8")).toBe("VICTIM");

    const dangling = join(victim, "created.dg");
    symlinkSync(dangling, join(work, "out", "b.dg"));
    const danglingFile = embedded(work, { "b.dg": MODEL }, "dangling.svg");
    expect((await dg(work, "source", danglingFile, "-o", "out")).code).toBe(EXIT_USAGE);
    expect(existsSync(dangling)).toBe(false);
  });

  it("follows a symlinked output folder the user chose, and extracts nested files into it", async () => {
    const { root, work } = fixture();
    const real = join(root, "real");
    mkdirSync(real);
    symlinkSync(real, join(work, "alias"));
    const file = embedded(work, { "sub/a.dg": MODEL, "sub/b.dg": VIEW });
    const result = await dg(work, "source", file, "-o", "alias");
    expect(result.code).toBe(EXIT_OK);
    expect(readFileSync(join(real, "sub", "a.dg"), "utf8")).toBe(MODEL);
    expect(readFileSync(join(real, "sub", "b.dg"), "utf8")).toBe(VIEW);
  });

  it("refuses an output path that is an existing file", async () => {
    const { work } = fixture();
    const file = embedded(work, { "a.dg": MODEL });
    writeFileSync(join(work, "out"), "not a folder");
    const result = await dg(work, "source", file, "-o", "out");
    expect(result.code).toBe(EXIT_USAGE);
    expect(readFileSync(join(work, "out"), "utf8")).toBe("not a folder");
  });

  it("refuses an output path whose parent is a file before writing anything", async () => {
    const { work } = fixture();
    const file = embedded(work, { "a.dg": MODEL });
    writeFileSync(join(work, "blocker.txt"), "not a folder");
    const result = await dg(work, "source", file, "-o", "blocker.txt/out");
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.err).toContain("not a folder");
    expect(existsSync(join(work, "blocker.txt", "out", "a.dg"))).toBe(false);
  });

  it("refuses a FIFO at the target without writing to it or blocking", async () => {
    const { work } = fixture();
    mkdirSync(join(work, "out"));
    execFileSync("mkfifo", [join(work, "out", "pipe.dg")]);
    const file = embedded(work, { "ok.dg": MODEL, "pipe.dg": VIEW });
    const result = await dg(work, "source", file, "-o", "out");
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.err).toMatch(/not a regular file/);
    expect(reads.writes).not.toContain(join(work, "out", "pipe.dg"));
    expect(existsSync(join(work, "out", "ok.dg"))).toBe(false);
  });

  it("refuses a hard-linked target so no file outside the folder changes, and leaves earlier files alone", async () => {
    const { work, victim, marker } = fixture();
    mkdirSync(join(work, "out"));
    writeFileSync(join(work, "out", "ok.dg"), "OLD");
    linkSync(marker, join(work, "out", "linked.dg"));
    const file = embedded(work, { "ok.dg": MODEL, "linked.dg": VIEW });
    const result = await dg(work, "source", file, "-o", "out");
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.err).toMatch(/hard-linked/);
    expect(readFileSync(join(work, "out", "ok.dg"), "utf8")).toBe("OLD");
    expect(readFileSync(marker, "utf8")).toBe("VICTIM");
    expect(readdirSync(victim)).toEqual(["marker.txt"]);
  });

  it.each([
    ["names differing only by case", ["A.dg", "a.dg"]],
    ["Unicode-equivalent names (composed and decomposed)", ["caf\u00e9.dg", "cafe\u0301.dg"]],
    ["folders differing only by case", ["Sub/a.dg", "sub/b.dg"]],
    ["a file and a folder differing only by case", ["Sub", "sub/b.dg"]],
  ])("refuses %s as a portable path collision before writing any file", async (_label, pair) => {
    const { work } = fixture();
    const files = Object.fromEntries([["ok.dg", MODEL], ...pair.map((name) => [name, VIEW] as const)]);
    const file = embedded(work, files);
    const result = await dg(work, "source", file, "-o", "out");
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.err).toMatch(/portable path collision/);
    expect(existsSync(join(work, "out"))).toBe(false);
    expect(reads.writes.filter((path) => path.startsWith(join(work, "out")))).toEqual([]);
  });

  it("keeps ordinary nested files and leading-dot names", async () => {
    const { work } = fixture();
    const file = embedded(work, { ".env.dg": MODEL, "sub/.hidden.dg": VIEW, "sub/deeper/x.dg": MODEL });
    const result = await dg(work, "source", file, "-o", "out");
    expect(result.code).toBe(EXIT_OK);
    expect(readFileSync(join(work, "out", ".env.dg"), "utf8")).toBe(MODEL);
    expect(readFileSync(join(work, "out", "sub", ".hidden.dg"), "utf8")).toBe(VIEW);
    expect(readFileSync(join(work, "out", "sub", "deeper", "x.dg"), "utf8")).toBe(MODEL);
  });
});
