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
it('keeps the cloud starter small even when the gallery grows',async()=>{
 const {starterFiles}=await import('../src/shared/deps.ts');
 const files={'place-order.dg':'sequence\nuse ./system.dg','system.dg':'model',...Object.fromEntries(Array.from({length:40},(_,i)=>['example'+i+'.dg','flow']))};
 expect(Object.keys(starterFiles(files))).toEqual(['place-order.dg','system.dg']);
});
