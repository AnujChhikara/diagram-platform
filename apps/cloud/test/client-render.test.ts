import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { HttpError } from "../src/http.ts";
import { access, sourceRevision } from "../src/diagrams.ts";
import { storeClientScene, readClientScene, clientSceneKey } from "../src/client-render.ts";
import { workspaceStamp } from "../src/render-cache.ts";
import { parseClientScene } from "../src/client-scene.ts";
import { sha256 } from "../src/crypto.ts";
import { RENDERER_VERSION } from "@dg/core/portable";
import { database, alice, bob } from "./helpers/database.ts";

let harness: Awaited<ReturnType<typeof database>>;
beforeAll(async () => { harness = await database(); });
afterAll(async () => harness?.close());
beforeEach(async () => {
  await harness.env.DB.batch([harness.env.DB.prepare("DELETE FROM diagrams"), harness.env.DB.prepare("DELETE FROM account_daily_usage")]);
  const objects = await harness.env.BUCKET.list();
  await Promise.all(objects.objects.map((object) => harness.env.BUCKET.delete(object.key)));
});

const scene = { width: 10, height: 8, items: [{ kind: "shape", shape: "box", x: 0, y: 0, width: 1, height: 1, role: "node" }] };

it("stores and reads a client scene when revision and stamp match", async () => {
  const { env } = harness;
  const diagram = await (await import("../src/diagrams.ts")).createDiagram(env, alice, "u:alice", "view.dg", "flow");
  const row = await access(env, alice, diagram.id, "read");
  const stamp = await workspaceStamp(env, row.space);
  await storeClientScene(env, alice, diagram.id, diagram.revision, scene);
  const read = await readClientScene(env, row, stamp);
  expect(read).toMatchObject({ width: 10, height: 8 });
});

it("rejects a missing or stale revision with 409", async () => {
  const { env } = harness;
  const diagram = await (await import("../src/diagrams.ts")).createDiagram(env, alice, "u:alice", "view.dg", "flow");
  await expect(storeClientScene(env, alice, diagram.id, undefined, scene)).rejects.toMatchObject({ status: 409 });
  await expect(storeClientScene(env, alice, diagram.id, "stale", scene)).rejects.toMatchObject({ status: 409 });
});

it("returns undefined after a dependency/workspace stamp change", async () => {
  const { env } = harness;
  const diagram = await (await import("../src/diagrams.ts")).createDiagram(env, alice, "u:alice", "view.dg", "flow");
  const row = await access(env, alice, diagram.id, "read");
  const stamp = await workspaceStamp(env, row.space);
  await storeClientScene(env, alice, diagram.id, diagram.revision, scene);
  await (await import("../src/diagrams.ts")).createDiagram(env, alice, "u:alice", "other.dg", "flow");
  const newStamp = await workspaceStamp(env, row.space);
  expect(newStamp).not.toBe(stamp);
  expect(await readClientScene(env, row, newStamp)).toBeUndefined();
});

it("returns undefined for a corrupt object", async () => {
  const { env } = harness;
  const diagram = await (await import("../src/diagrams.ts")).createDiagram(env, alice, "u:alice", "view.dg", "flow");
  const row = await access(env, alice, diagram.id, "read");
  const stamp = await workspaceStamp(env, row.space);
  await storeClientScene(env, alice, diagram.id, diagram.revision, scene);
  await env.BUCKET.put(clientSceneKey(diagram.id, stamp), "{not json", { httpMetadata: { contentType: "application/json" }, customMetadata: { workspaceStamp: stamp, sourceRevision: sourceRevision(row), rendererVersion: "2", sha256: "bad" } });
  expect(await readClientScene(env, row, stamp)).toBeUndefined();
});

it("denies readers without write access", async () => {
  const { env } = harness;
  const diagram = await (await import("../src/diagrams.ts")).createDiagram(env, alice, "u:alice", "view.dg", "flow");
  await expect(storeClientScene(env, bob, diagram.id, diagram.revision, scene)).rejects.toMatchObject({ status: 404 });
});

it("rejects an unsafe workspace stamp in the cache key", () => {
  expect(() => clientSceneKey("d1", "short")).toThrow(HttpError);
  expect(() => clientSceneKey("d1", "a".repeat(64))).toThrow(HttpError);
  expect(clientSceneKey("d1", "a".repeat(43))).toBe(`renders/d1/client-scenes/${"a".repeat(43)}.json`);
});

it("a stale writer cannot affect a scene stored under a newer stamp", async () => {
  const { env } = harness;
  const diagram = await (await import("../src/diagrams.ts")).createDiagram(env, alice, "u:alice", "view.dg", "flow");
  const row = await access(env, alice, diagram.id, "read");
  const staleStamp = await workspaceStamp(env, row.space);

  await (await import("../src/diagrams.ts")).createDiagram(env, alice, "u:alice", "other.dg", "flow");
  const newStamp = await workspaceStamp(env, row.space);
  expect(newStamp).not.toBe(staleStamp);

  await storeClientScene(env, alice, diagram.id, diagram.revision, { ...scene, width: 20 });

  // A lagging writer with the stale stamp lands a fully valid object at the old key.
  const serialized = JSON.stringify(scene);
  await env.BUCKET.put(clientSceneKey(diagram.id, staleStamp), serialized, {
    httpMetadata: { contentType: "application/json" },
    customMetadata: {
      workspaceStamp: staleStamp,
      sourceRevision: sourceRevision(row),
      rendererVersion: RENDERER_VERSION,
      sha256: await sha256(serialized),
    },
  });

  expect(await readClientScene(env, row, newStamp)).toMatchObject({ width: 20, height: 8 });
});
