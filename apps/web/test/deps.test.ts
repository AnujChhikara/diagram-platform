import { describe, expect, it } from "vitest";
import { dependencies, usedFiles } from "../src/shared/deps.ts";

describe("dependencies", () => {
  it("resolves relative, parent and bare references", () => {
    const files = {
      "a/main.dg": "model x\nuse ./b/helper.dg\nuse ../shared/common.dg\nuse base.dg",
      "a/b/helper.dg": "model h",
      "shared/common.dg": "model c",
      "a/base.dg": "model b",
    };
    expect(usedFiles(files, "a/main.dg").sort()).toEqual([
      "a/b/helper.dg",
      "a/base.dg",
      "shared/common.dg",
    ]);
    expect(Object.keys(dependencies(files, "a/main.dg")).sort()).toEqual([
      "a/b/helper.dg",
      "a/base.dg",
      "shared/common.dg",
    ]);
  });
});