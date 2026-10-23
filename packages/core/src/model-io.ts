import { print } from "@dg/dsl";
import { Document, familyIssues } from "@dg/model";

export class ModelError extends Error {}

export function sourceFromModel(model: unknown): string {
  const candidate = typeof model === "object" && model !== null ? { version: "dg/1", uses: [], edges: [], ...(model as object) } : model;
  const result = Document.safeParse(candidate);
  if (!result.success) {
    const problems = result.error.issues.slice(0, 8).map((issue) => `${issue.path.join(".") || "model"}: ${issue.message}`);
    throw new ModelError(`the model does not match the schema: ${problems.join("; ")}`);
  }
  const issues=familyIssues(result.data,new Set(),result.data.uses.length>0);
  if(issues.length)throw new ModelError(issues.map(i=>i.message).join("; "));
  return print(result.data);
}
