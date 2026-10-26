import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { access, createDiagram } from "../src/diagrams.ts";
import { renderStored } from "../src/jobs.ts";
import { svgFor, thumbnailFor } from "../src/engine.ts";
import { alice, database } from "./helpers/database.ts";
import { editSource, listKinds } from "@dg/core/portable";

vi.mock("../src/engine.ts", () => ({
  svgFor: vi.fn(async () => "<svg>small</svg>"),
  lightSvgFor: vi.fn(async () => "<svg>light</svg>"),
  thumbnailFor: vi.fn(async () => new Uint8Array([1, 2, 3])),
}));

let harness: Awaited<ReturnType<typeof database>>;

beforeAll(async () => {
  harness = await database();
});

afterAll(async () => {
  await harness?.close();
});

beforeEach(async () => {
  await harness.env.DB.batch([
    harness.env.DB.prepare("DELETE FROM diagrams"),
    harness.env.DB.prepare("DELETE FROM account_daily_usage"),
  ]);
  const objects = await harness.env.BUCKET.list();
  await Promise.all(objects.objects.map((object) => harness.env.BUCKET.delete(object.key)));
  vi.clearAllMocks();
});

function largeSource(): string {
  const kind = "flow";
  const nodeType = listKinds().find((item) => item.kind === kind)?.nodeTypes?.[0] ?? "box";
  let source = kind;
  for (let i = 0; i < 100; i += 1) {
    source = editSource(source, [{ op: "add_node", id: `n${i}`, type: nodeType }]);
  }
  return source;
}

it("does not call svgFor or thumbnailFor for a large diagram", async () => {
  const { env } = harness;
  const diagram = await createDiagram(env, alice, "u:alice", "large.dg", largeSource());
  const row = await access(env, alice, diagram.id, "read");
  const result = await renderStored(env, row, true);
  expect(result).toBeUndefined();
  expect(vi.mocked(svgFor)).not.toHaveBeenCalled();
  expect(vi.mocked(thumbnailFor)).not.toHaveBeenCalled();
});

it("still calls svgFor for a small diagram", async () => {
  const { env } = harness;
  const diagram = await createDiagram(env, alice, "u:alice", "small.dg", "flow");
  const row = await access(env, alice, diagram.id, "read");
  await renderStored(env, row, false);
  expect(vi.mocked(svgFor)).toHaveBeenCalled();
});