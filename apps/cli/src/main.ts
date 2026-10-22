import { readFileSync } from "node:fs";
import { run } from "./cli.ts";

const code = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  stdin: () => readFileSync(0, "utf8"),
});
process.exitCode = code;
