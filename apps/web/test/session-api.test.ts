import { afterEach, expect, it, vi } from "vitest";
import { fetchSession } from "../src/shared/session.ts";
import { shouldRetry } from "../src/app/query-client.ts";
afterEach(() => vi.unstubAllGlobals());
it.each([null, {}, {cloud:true}, {cloud:true,user:{id:"",email:""}}, {cloud:"false"}, {cloud:true,user:42}])("rejects malformed identity %j", async (body) => {
  vi.stubGlobal("fetch", async () => Response.json(body));
  await expect(fetchSession()).rejects.toThrow();
});
it("allows local mode only when explicitly reported", async () => {
  vi.stubGlobal("fetch", async () => Response.json({cloud:false}));
  expect((await fetchSession()).kind).toBe("local");
});
it("does not downgrade a server failure into local mode", async () => {
  vi.stubGlobal("fetch", async () => new Response("offline",{status:503}));
  await expect(fetchSession()).rejects.toThrow("503");
});
it.each([401,403,404])("does not retry status %i", (status) => expect(shouldRetry(0,{status})).toBe(false));
