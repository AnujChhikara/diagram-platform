import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { KINDS } from "@dg/model";
import { ModelError, buildReference, listKinds, sourceFromModel } from "../src/index.ts";

describe("language reference", () => {
  it("is what llms.txt serves (run pnpm build:reference after changing the registry)", () => {
    const served = readFileSync(fileURLToPath(new URL("../../../apps/web/public/llms.txt", import.meta.url)), "utf8");
    expect(served).toBe(buildReference());
  });

  it("covers every kind", () => {
    const reference = buildReference();
    for (const spec of Object.values(KINDS)) expect(reference).toContain(`: ${spec.kind}\n`);
    expect(listKinds().map((kind) => kind.kind)).toEqual(Object.keys(KINDS));
  });
});

describe("JSON models", () => {
  it("prints a minimal model as canonical text", () => {
    const source = sourceFromModel({
      kind: "flow",
      title: "Ship",
      nodes: [
        { id: "a", type: "start", label: "Begin", attrs: {} },
        { id: "b", type: "end", label: "Done", attrs: {} },
      ],
      edges: [{ id: "a->b#1", from: "a", to: "b", style: "sync" }],
    });
    expect(source).toBe('flow "Ship"\n\nstart a "Begin"\nend b "Done"\n\na -> b\n');
    expect(parse(source).diagnostics).toEqual([]);
  });

  it("explains what is wrong with a bad model", () => {
    expect(() => sourceFromModel({ kind: "flow", nodes: [{ id: "a", type: "blob", attrs: {} }] })).toThrow(ModelError);
    expect(() => sourceFromModel({ kind: "flow", nodes: [{ id: "a", type: "blob", attrs: {} }] })).toThrow(/nodes\.0\.type/);
  });
});
