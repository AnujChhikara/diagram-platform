import { describe, expect, it } from "vitest";
import { dependencies, exportSourceBundle, usedFiles } from "../src/shared/deps.ts";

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
it("bundles only parser-reachable sources, including transitive relative uses", async () => {
  const files = {
    "views/main.dg": "architecture\nuse ../models/service.dg\n",
    "models/service.dg": "model\nuse ./base.dg\nservice api",
    "models/base.dg": "model\nstore data",
    ...Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`unused-${index}.dg`, "flow\n"])),
  };
  const bundle = await exportSourceBundle(files, "views/main.dg");
  expect(bundle.valid).toBe(true);
  expect(Object.keys(bundle.files).sort()).toEqual(["models/base.dg", "models/service.dg", "views/main.dg"]);
  expect(Object.keys(bundle.files)).toHaveLength(3);
});

it("keeps a missing use diagnostic without reading or inventing a dependency", async () => {
  const bundle = await exportSourceBundle({ "views/main.dg": "architecture\nuse ../missing/model.dg\n" }, "views/main.dg");
  expect(bundle.valid).toBe(false);
  expect(Object.keys(bundle.files)).toEqual(["views/main.dg"]);
  expect(bundle.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ code: "E113", severity: "error" })]));
});

it('keeps the cloud starter small even when the gallery grows',async()=>{
 const {starterFiles}=await import('../src/shared/deps.ts');
 const files={'place-order.dg':'sequence\nuse ./system.dg','system.dg':'model',...Object.fromEntries(Array.from({length:40},(_,i)=>['example'+i+'.dg','flow']))};
 expect(Object.keys(starterFiles(files))).toEqual(['place-order.dg','system.dg']);
});
