import { describe, expect, it } from "vitest";
import { compile } from "../src/workspace.ts";
import { copyName, moveFile, moveFiles, relativePath } from "../src/moves.ts";

describe("relativePath", () => {
  it.each([
    ["a.dg", "b.dg", "./b.dg"],
    ["x/a.dg", "x/b.dg", "./b.dg"],
    ["x/a.dg", "b.dg", "../b.dg"],
    ["a.dg", "x/y/b.dg", "./x/y/b.dg"],
    ["x/y/a.dg", "x/z/b.dg", "../z/b.dg"],
  ])("%s → %s is %s", (from, to, expected) => {
    expect(relativePath(from, to)).toBe(expected);
  });
});

describe("moveFile", () => {
  const files = {
    "system.dg": "model shop\n",
    "order.dg": "sequence\nuse ./system.dg\na -> b\n",
    "billing/invoice.dg": "sequence\nuse ../system.dg\n",
    "other.dg": "flow\nstart s\n",
  };

  it("renames a used file and fixes every use line", () => {
    const moved = moveFile(files, "system.dg", "models/shop.dg");
    expect(Object.keys(moved.files).sort()).toEqual(["billing/invoice.dg", "models/shop.dg", "order.dg", "other.dg"]);
    expect(moved.files["order.dg"]).toContain("use ./models/shop.dg");
    expect(moved.files["billing/invoice.dg"]).toContain("use ../models/shop.dg");
    expect(moved.changed.sort()).toEqual(["billing/invoice.dg", "order.dg"]);
  });

  it("keeps a moved file's own use lines pointing at the same target", () => {
    const moved = moveFile(files, "order.dg", "billing/order.dg");
    expect(moved.files["billing/order.dg"]).toContain("use ../system.dg");
    expect(compile(moved.files, "billing/order.dg").diagnostics.filter((item) => item.message.startsWith("cannot load"))).toEqual([]);
  });

  it("leaves untouched files and unrelated use lines alone", () => {
    const moved = moveFile(files, "other.dg", "renamed.dg");
    expect(moved.changed).toEqual([]);
    expect(moved.files["order.dg"]).toBe(files["order.dg"]);
  });

  it("moves several files at once, like a folder", () => {
    const moved = moveFiles(files, new Map([["billing/invoice.dg", "finance/invoice.dg"]]));
    expect(moved.files["finance/invoice.dg"]).toContain("use ../system.dg");
  });
});

describe("copyName", () => {
  it("adds -copy, then a number", () => {
    expect(copyName("flow.dg", new Set())).toBe("flow-copy.dg");
    expect(copyName("a/flow.dg", new Set(["a/flow-copy.dg"]))).toBe("a/flow-copy-2.dg");
  });
});
