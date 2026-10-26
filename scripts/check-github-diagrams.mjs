#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(root, "apps", "cli", "src", "main.ts");
const diagram = join(root, "docs", "examples", "github", "architecture.dg");
const outputs = [
  { file: join(root, "docs", "examples", "github", "architecture.svg"), preset: "github-readme-light" },
  { file: join(root, "docs", "examples", "github", "architecture-dark.svg"), preset: "github-readme-dark" },
];
const writeMode = process.argv.includes("--write");

function runCli(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`CLI failed (${result.status}): ${(result.stdout || "") + (result.stderr || "")}`.trim());
  }
  return result;
}

if (!existsSync(diagram)) {
  console.error(`missing diagram source: ${relative(root, diagram)}`);
  process.exit(1);
}

if (writeMode) {
  for (const output of outputs) {
    runCli(["export", relative(root, diagram), "--preset", output.preset, "--format", "svg", "-o", relative(root, output.file)]);
    console.log(`wrote ${relative(root, output.file)}`);
  }
  process.exit(0);
}

const tempDir = mkdtempSync(join(tmpdir(), "dg-github-"));
let stale = 0;
try {
  for (const output of outputs) {
    const tempFile = join(tempDir, basename(output.file));
    runCli(["export", relative(root, diagram), "--preset", output.preset, "--format", "svg", "-o", tempFile]);
    const rel = relative(root, output.file);
    if (!existsSync(output.file)) {
      console.error(`missing ${rel} (regenerate with: node scripts/check-github-diagrams.mjs --write)`);
      stale++;
      continue;
    }
    const committed = readFileSync(output.file);
    const fresh = readFileSync(tempFile);
    if (committed.length !== fresh.length || !committed.equals(fresh)) {
      console.error(`stale ${rel} (regenerate with: node scripts/check-github-diagrams.mjs --write)`);
      stale++;
    }
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

console.error(`${outputs.length} generated diagram(s) checked`);
process.exitCode = stale > 0 ? 1 : 0;