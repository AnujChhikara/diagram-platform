import { describe, expect, it } from "vitest";
import { MAX_BODY_BYTES, readJson } from "../src/http.ts";

describe("bounded request bodies", () => {
  it("counts encoded bytes, not JavaScript characters", async () => {
    const text = JSON.stringify({source:"é".repeat(MAX_BODY_BYTES / 2)});
    await expect(readJson(new Request("https://diagrams.test/api/render",{method:"POST",body:text})).then(() => undefined)).rejects.toMatchObject({status:413});
  });
  it("stops chunked bodies before buffering all incoming data", async () => {
    let pulls = 0;
    let cancelled = false;
    const body = new ReadableStream({
      pull(controller) {pulls++;controller.enqueue(new Uint8Array(1024*1024));if(pulls===50)controller.close();},
      cancel() { cancelled=true; },
    });
    const request = new Request("https://diagrams.test/api/render",{method:"POST",body,duplex:"half"} as RequestInit);
    await expect(readJson(request)).rejects.toMatchObject({status:413});
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThan(8);
  });
  it("accepts a small JSON body without a declared length", async () => {
    expect(await readJson(new Request("https://diagrams.test/api/render",{method:"POST",body:'{"ok":true}'}))).toEqual({ok:true});
  });
});
