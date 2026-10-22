import { describe, expect, it } from "vitest";
import { highlightToHtml } from "../src/shared/dg-language.ts";

describe("highlightToHtml", () => {
  it("escapes markup in untrusted source", () => {
    const html = highlightToHtml('flow "<img src=x onerror=alert(1)>"\nstart s "<script>alert(1)</script>"');
    expect(html).not.toMatch(/<img|<script/);
    expect(html).toContain("&lt;script&gt;");
  });
});
