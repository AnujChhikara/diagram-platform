import { describe, expect, it } from "vitest";
import { randomToken, sign, unsign } from "../src/crypto.ts";
import { diagramHeader, readName, readSource } from "../src/diagrams.ts";
import { HttpError, cookie, readCookie } from "../src/http.ts";
import { planCopy, renameUses } from "../src/share.ts";
import { bearerUser, readTokenName } from "../src/tokens.ts";
import { allows, readSpace } from "../src/spaces.ts";
import { readInviteRole, readTeamName } from "../src/teams.ts";

describe("signed values", () => {
  it("round-trip with the right secret", async () => {
    const signed = await sign("state-123", "secret");
    expect(await unsign(signed, "secret")).toBe("state-123");
  });

  it("reject a changed value or another secret", async () => {
    const signed = await sign("state-123", "secret");
    expect(await unsign(signed.replace("state-123", "state-124"), "secret")).toBeUndefined();
    expect(await unsign(signed, "other")).toBeUndefined();
    expect(await unsign("no-dot-here", "secret")).toBeUndefined();
  });

  it("makes tokens that are long and different each time", () => {
    const first = randomToken();
    expect(first).toMatch(/^[\w-]{43}$/);
    expect(randomToken()).not.toBe(first);
  });
});

describe("diagram input", () => {
  it("accepts plain .dg names", () => {
    expect(readName("place-order.dg")).toBe("place-order.dg");
    expect(readName("v2_model.dg")).toBe("v2_model.dg");
  });

  it.each(["../x.dg", "x.txt", ".hidden.dg", "", 42])("rejects %s", (name) => {
    expect(() => readName(name)).toThrow(HttpError);
  });

  it("caps sources at 256 KB", () => {
    expect(readSource("flow")).toBe("flow");
    expect(() => readSource("x".repeat(256 * 1024 + 1))).toThrow(/256 KB/);
    expect(() => readSource(7)).toThrow(HttpError);
  });
});

describe("cookies", () => {
  it("are HttpOnly and SameSite=Lax, Secure only when asked", () => {
    expect(cookie("dg_session", "abc", { maxAge: 60, secure: false })).toBe("dg_session=abc; Path=/; Max-Age=60; HttpOnly; SameSite=Lax");
    expect(cookie("dg_session", "abc", { maxAge: 60, secure: true })).toContain("; Secure");
  });

  it("read back from a request", () => {
    const request = new Request("http://localhost/", { headers: { cookie: "a=1; dg_session=tok.en; b=2" } });
    expect(readCookie(request, "dg_session")).toBe("tok.en");
    expect(readCookie(request, "missing")).toBeUndefined();
  });
});

describe("diagram headers", () => {
  it("read the kind and title, digits included", () => {
    expect(diagramHeader('c4 "Shop: containers"\nperson buyer')).toEqual({ kind: "c4", title: "Shop: containers" });
    expect(diagramHeader("# a comment\n\nmodel shop")).toEqual({ kind: "model", title: null });
    expect(diagramHeader("")).toEqual({ kind: "unknown", title: null });
  });
});

describe("making a copy", () => {
  const sources = { "place-order.dg": 'sequence "Place an order"\nuse ./system.dg\ncustomer -> checkout: hi\n', "system.dg": "model shop\n" };

  it("copies everything into an empty account under the same names", () => {
    expect(planCopy(sources, "place-order.dg", {})).toEqual({ files: Object.entries(sources), entry: "place-order.dg" });
  });

  it("renames on a clash and points use lines at the renamed file", () => {
    const plan = planCopy(sources, "place-order.dg", { "place-order.dg": "flow", "system.dg": "model other\n" });
    expect(plan.entry).toBe("place-order-copy.dg");
    expect(Object.fromEntries(plan.files)).toEqual({
      "place-order-copy.dg": 'sequence "Place an order"\nuse ./system-copy.dg\ncustomer -> checkout: hi\n',
      "system-copy.dg": "model shop\n",
    });
  });

  it("reuses an identical file the viewer already has, but always copies the diagram itself", () => {
    const plan = planCopy(sources, "place-order.dg", { "system.dg": "model shop\n", "place-order.dg": sources["place-order.dg"], "place-order-copy.dg": "x" });
    expect(plan.files.map(([name]) => name)).toEqual(["place-order-copy-2.dg"]);
    expect(plan.files[0]![1]).toContain("use ./system.dg");
  });

  it("only rewrites use lines", () => {
    expect(renameUses("use system.dg\nnote over a: system.dg stays\n", new Map([["system.dg", "system-copy.dg"]]))).toBe("use system-copy.dg\nnote over a: system.dg stays\n");
  });
});

describe("access tokens", () => {
  it("need a plain name", () => {
    expect(readTokenName("  Claude Code on my laptop ")).toBe("Claude Code on my laptop");
    expect(() => readTokenName("<script>")).toThrow(HttpError);
    expect(() => readTokenName("")).toThrow(HttpError);
  });

  it("are read only from a dg_ bearer header", async () => {
    const lookups: unknown[][] = [];
    const db = {
      prepare: () => ({
        bind: (...values: unknown[]) => {
          lookups.push(values);
          return { first: async () => null, run: async () => ({}) };
        },
      }),
    };
    const env = { DB: db } as unknown as Parameters<typeof bearerUser>[1];
    expect(await bearerUser(new Request("http://x/mcp", { headers: { authorization: "Basic abc" } }), env)).toBeUndefined();
    expect(await bearerUser(new Request("http://x/mcp"), env)).toBeUndefined();
    expect(lookups).toHaveLength(0);
    expect(await bearerUser(new Request("http://x/mcp", { headers: { authorization: "Bearer dg_abc-123" } }), env)).toBeUndefined();
    expect(lookups).toHaveLength(1);
    expect(lookups[0]![0]).not.toContain("dg_abc-123");
  });
});

describe("folder names", () => {
  it("accept up to five folders", () => {
    expect(readName("billing/invoice.dg")).toBe("billing/invoice.dg");
    expect(readName("a/b/c/d/e.dg")).toBe("a/b/c/d/e.dg");
  });

  it.each(["/root.dg", "a//b.dg", "a/../b.dg", "a/.hidden/b.dg", "a/b/c/d/e/f.dg"])("reject %s", (name) => {
    expect(() => readName(name)).toThrow(HttpError);
  });
});

describe("workspaces and roles", () => {
  const user = { id: "u1", email: "a@b.test", name: null, avatarUrl: null };

  it("rank roles: viewers read, editors write, owners manage", () => {
    expect([allows("viewer", "read"), allows("viewer", "write"), allows("editor", "write"), allows("editor", "manage"), allows("owner", "manage")]).toEqual([true, false, true, false, true]);
    expect(allows(undefined, "read")).toBe(false);
  });

  it("default to the personal workspace and refuse anything malformed", () => {
    expect(readSpace(undefined, user)).toBe("u:u1");
    expect(readSpace("", user)).toBe("u:u1");
    expect(readSpace("t:3c97be4c-24ad-4d06-8247-2965bc084cc4", user)).toBe("t:3c97be4c-24ad-4d06-8247-2965bc084cc4");
    expect(() => readSpace("x:1", user)).toThrow(HttpError);
    expect(() => readSpace("t:'; DROP TABLE", user)).toThrow(HttpError);
  });

  it("validate team names and invite roles", () => {
    expect(readTeamName("  Platform & Infra ")).toBe("Platform & Infra");
    expect(() => readTeamName("<b>")).toThrow(HttpError);
    expect(readInviteRole("viewer")).toBe("viewer");
    expect(() => readInviteRole("owner")).toThrow(HttpError);
  });
});


it("copies intermediate models when their transitive dependencies collide", () => {
 const sources={"root.dg":"flow\nuse ./mid.dg\n", "mid.dg":"model mid\nuse ./leaf.dg\n", "leaf.dg":'model leaf\nnode a "Source"\n'};
 const plan=planCopy(sources,"root.dg",{"mid.dg":sources["mid.dg"],"leaf.dg":'model leaf\nnode a "Wrong"\n'});
 const files=Object.fromEntries(plan.files);
 expect(files["root.dg"]).toContain("use ./mid-copy.dg");
 expect(files["mid-copy.dg"]).toContain("use ./leaf-copy.dg");
 expect(files["leaf-copy.dg"]).toContain("Source");
});
it("rewrites folder-relative and parent-relative copied dependencies",()=>{
 expect(renameUses("use ./model.dg\nuse ../shared.dg\n",new Map([["folder/model.dg","folder/model-copy.dg"],["shared.dg","shared-copy.dg"]]),"folder/root.dg"))
 .toBe("use ./model-copy.dg\nuse ../shared-copy.dg\n");
});
