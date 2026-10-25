// @vitest-environment node
import { describe, expect, it } from "vitest";
import { hasErrors } from "@dg/dsl";
import { render } from "@dg/api";
import { DIAGRAM_TEMPLATES } from "../src/features/templates/catalog.ts";

const EXPECTED_KINDS: Record<string, string> = {
  "system-architecture": "model",
  "microservices": "architecture",
  "data-pipeline": "sankey",
  "ai-application": "flow",
  "infrastructure-iac": "model",
  "org-chart": "orgchart",
  "sequence-flow": "sequence",
  "kubernetes-deployment": "model",
};

describe("diagram template catalog", () => {
  it("exports eight unique templates with the required fields", () => {
    expect(DIAGRAM_TEMPLATES).toHaveLength(8);
    const ids = new Set(DIAGRAM_TEMPLATES.map((template) => template.id));
    expect(ids.size).toBe(DIAGRAM_TEMPLATES.length);
    for (const template of DIAGRAM_TEMPLATES) {
      expect(template.id).toBeTruthy();
      expect(template.title).toBeTruthy();
      expect(template.description).toBeTruthy();
      expect(template.category).toBeTruthy();
      expect(Array.isArray(template.tags)).toBe(true);
      expect(template.entry).toBeTruthy();
      expect(template.files).toBeTruthy();
      expect(template.files[template.entry]).toBeTruthy();
    }
  });

  it.each(DIAGRAM_TEMPLATES)("compiles and renders template '$id' without errors", async (template) => {
    const result = await render({
      files: template.files,
      entry: template.entry,
    });

    expect(result.ok).toBe(true);
    expect(hasErrors(result.diagnostics)).toBe(false);
    expect(result.kind).toBe(EXPECTED_KINDS[template.id]);
    expect(result.svg).toBeDefined();
    expect(typeof result.svg).toBe("string");
    expect(result.svg?.trim().length).toBeGreaterThan(0);
    expect(result.svg).toContain("<svg");
  });
});

