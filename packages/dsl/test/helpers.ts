import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Document } from "@dg/model";
import { parse, type Resolver } from "../src/index.ts";

export const EXAMPLES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples");

export function exampleNames(): string[] {
  return readdirSync(EXAMPLES_DIR).filter((name) => name.endsWith(".dg")).sort();
}

export function readExample(name: string): string {
  return readFileSync(join(EXAMPLES_DIR, name), "utf8");
}

export const exampleResolver: Resolver = (path) => {
  const source = readFileSync(join(EXAMPLES_DIR, path), "utf8");
  return parse(source).doc;
};

export function resolverFor(docs: Record<string, Document>): Resolver {
  return (path) => docs[path];
}
