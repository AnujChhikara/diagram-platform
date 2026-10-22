import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { compile, layout, toPng, toSvg } from "@dg/core";
import { formatDiagnostic } from "@dg/dsl";

const [input, outDir = "out"] = process.argv.slice(2);
if (!input) throw new Error("usage: render-example <file.dg> [out-dir]");

const file = resolve(input);
const folder = dirname(file);
const files = Object.fromEntries(
  readdirSync(folder)
    .filter((name) => name.endsWith(".dg"))
    .map((name) => [name, readFileSync(join(folder, name), "utf8")]),
);
const compiled = compile(files, basename(file));
for (const item of compiled.diagnostics) console.error(formatDiagnostic(input, item));
if (!compiled.ok) process.exit(1);

const scene = await layout(compiled);
const name = basename(file, ".dg");
const target = resolve(outDir);
writeFileSync(join(target, `${name}.svg`), toSvg(scene));
writeFileSync(join(target, `${name}.light.png`), toPng(scene, "light", 2));
writeFileSync(join(target, `${name}.dark.png`), toPng(scene, "dark", 2));
console.log(`${name}: ${scene.width}x${scene.height} -> ${target}`);
