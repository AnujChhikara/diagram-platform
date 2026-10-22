import { print } from "@dg/dsl";
import { Document } from "@dg/model";

export class ModelError extends Error {}

export function sourceFromModel(model: unknown): string {
  const candidate = typeof model === "object" && model !== null ? { version: "dg/1", uses: [], edges: [], ...(model as object) } : model;
  const result = Document.safeParse(candidate);
  if (!result.success) {
    const problems = result.error.issues.slice(0, 8).map((issue) => `${issue.path.join(".") || "model"}: ${issue.message}`);
    throw new ModelError(`the model does not match the schema: ${problems.join("; ")}`);
  }
  return print(result.data);
}
