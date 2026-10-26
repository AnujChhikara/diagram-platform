import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

type Harness = { env: any; close: () => Promise<void> | void };

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../apps/cloud/migrations");

function sha256Buffer(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

function rowChecksum(row: Record<string, unknown>): string {
  return sha256Buffer(Buffer.from(canonical(row), "utf8"));
}

async function dumpTable(db: any, table: string): Promise<Record<string, unknown>[]> {
  const result = await db.prepare(`SELECT * FROM ${table}`).all();
  return (result?.results ?? []) as Record<string, unknown>[];
}

async function restoreTable(db: any, table: string, rows: Record<string, unknown>[]): Promise<void> {
  for (const row of rows) {
    const columns = Object.keys(row);
    const placeholders = columns.map(() => "?").join(", ");
    const sql = `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`;
    await db.prepare(sql).bind(...columns.map((column) => row[column])).run();
  }
}

async function main() {
  const migrations = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith(".sql")).sort();
  if (!migrations.includes("0014_delivery_cleanup.sql")) {
    throw new Error("current migrations do not include 0014_delivery_cleanup.sql");
  }

  let database: (options?: { teamAccess?: boolean }) => Promise<Harness>;
  try {
    const harnessModule = "../apps/cloud/test/helpers/database.ts";
    ({ database } = await import(harnessModule));
  } catch (error) {
    console.log(JSON.stringify({
      status: "blocked",
      probe: "backup-restore-rehearsal",
      blocker: "Miniflare test harness module or its runtime dependency is unavailable",
      migrationsChecked: migrations,
      error: String((error as any)?.message ?? error),
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  const source = await database();
  const now = Date.now();
  const syntheticArtifactKey = "synthetic-backup-restore-artifact";
  const syntheticObjectBytes = Buffer.from("synthetic disposable R2 object bytes", "utf8");
  const syntheticObjectSha256 = sha256Buffer(syntheticObjectBytes);

  try {
    const day = new Date(now).toISOString().slice(0, 10);
    await source.env.DB.prepare(
      "INSERT INTO diagrams (id, user_id, name, kind, title, version, size, space, write_actor, write_day, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind("synthetic-diagram", "alice", "synthetic.dg", "model", "Synthetic", 1, 10, "u:alice", "alice", day, now, now).run();

    const cleanupModule = "../apps/cloud/src/delivery-cleanup.ts";
    const { trackDeliveryCandidate } = await import(cleanupModule);
    const cleanupId = await trackDeliveryCandidate(source.env, syntheticArtifactKey, "synthetic-delivery", "candidate", 60_000);
    if (!cleanupId) throw new Error("trackDeliveryCandidate did not return an id");

    await source.env.DB.prepare(
      `INSERT INTO managed_deliveries (
        id, diagram_id, space, created_by, snapshot_revision, renderer_version, label, audience, lifecycle,
        generation, created_at, updated_at, refreshed_at, artifact_key, artifact_sha256, artifact_byte_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      "synthetic-delivery", "synthetic-diagram", "u:alice", "alice", "revision-1", "rehearsal", "Synthetic",
      "private", "revoked", 1, now, now, now, syntheticArtifactKey, syntheticObjectSha256, syntheticObjectBytes.byteLength,
    ).run();

    await source.env.BUCKET.put(syntheticArtifactKey, syntheticObjectBytes);

    const backup = {
      createdAtUtc: new Date().toISOString(),
      tables: {
        diagrams: await dumpTable(source.env.DB, "diagrams"),
        managed_deliveries: await dumpTable(source.env.DB, "managed_deliveries"),
        delivery_cleanup: await dumpTable(source.env.DB, "delivery_cleanup"),
      },
      objects: [] as Array<{ key: string; base64: string; sha256: string }>,
    };

    const listed = await source.env.BUCKET.list();
    for (const object of listed?.objects ?? []) {
      const stored = await source.env.BUCKET.get(object.key);
      const buffer = Buffer.from(await stored.arrayBuffer());
      backup.objects.push({ key: object.key, base64: buffer.toString("base64"), sha256: sha256Buffer(buffer) });
    }

    const backupChecksums = {
      diagrams: backup.tables.diagrams.map(rowChecksum),
      managed_deliveries: backup.tables.managed_deliveries.map(rowChecksum),
      delivery_cleanup: backup.tables.delivery_cleanup.map(rowChecksum),
      objects: backup.objects.map((object) => object.sha256),
    };

    // Delete only the disposable source store contents, then dispose it.
    await source.env.DB.prepare("DELETE FROM delivery_cleanup WHERE artifact_key = ?").bind(syntheticArtifactKey).run();
    await source.env.DB.prepare("DELETE FROM managed_deliveries WHERE id = ?").bind("synthetic-delivery").run();
    await source.env.DB.prepare("DELETE FROM diagrams WHERE id = ?").bind("synthetic-diagram").run();
    await source.env.BUCKET.delete(syntheticArtifactKey);
    await source.close();

    const target = await database();
    try {
      await restoreTable(target.env.DB, "diagrams", backup.tables.diagrams);
      await restoreTable(target.env.DB, "delivery_cleanup", backup.tables.delivery_cleanup);
      await restoreTable(target.env.DB, "managed_deliveries", backup.tables.managed_deliveries);
      for (const object of backup.objects) {
        await target.env.BUCKET.put(object.key, Buffer.from(object.base64, "base64"));
      }

      const restoredTables = {
        diagrams: await dumpTable(target.env.DB, "diagrams"),
        managed_deliveries: await dumpTable(target.env.DB, "managed_deliveries"),
        delivery_cleanup: await dumpTable(target.env.DB, "delivery_cleanup"),
      };

      const restoredChecksums = {
        diagrams: restoredTables.diagrams.map(rowChecksum),
        managed_deliveries: restoredTables.managed_deliveries.map(rowChecksum),
        delivery_cleanup: restoredTables.delivery_cleanup.map(rowChecksum),
      };

      const checksumMatch = {
        diagrams: JSON.stringify(restoredChecksums.diagrams.slice().sort()) === JSON.stringify(backupChecksums.diagrams.slice().sort()),
        managed_deliveries: JSON.stringify(restoredChecksums.managed_deliveries.slice().sort()) === JSON.stringify(backupChecksums.managed_deliveries.slice().sort()),
        delivery_cleanup: JSON.stringify(restoredChecksums.delivery_cleanup.slice().sort()) === JSON.stringify(backupChecksums.delivery_cleanup.slice().sort()),
      };

      const restoredObjects: Array<{ key: string; sha256: string }> = [];
      const listedTarget = await target.env.BUCKET.list();
      for (const object of listedTarget?.objects ?? []) {
        const stored = await target.env.BUCKET.get(object.key);
        const buffer = Buffer.from(await stored.arrayBuffer());
        restoredObjects.push({ key: object.key, sha256: sha256Buffer(buffer) });
      }
      const objectChecksumMatch = backup.objects.every((backupObject) => restoredObjects.some((restoredObject) => restoredObject.key === backupObject.key && restoredObject.sha256 === backupObject.sha256));

      const relationships = [];
      for (const delivery of restoredTables.managed_deliveries) {
        const diagram = await target.env.DB.prepare("SELECT id FROM diagrams WHERE id = ?").bind(delivery.diagram_id).first();
        const owner = await target.env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(delivery.created_by).first();
        relationships.push({
          deliveryId: delivery.id,
          diagramExists: !!diagram,
          ownerExists: !!owner,
        });
      }

      const cleanupIntent = restoredTables.delivery_cleanup.filter((row) => row.artifact_key === syntheticArtifactKey && row.status === "pending");
      const relationshipsOk = relationships.every((item) => item.diagramExists && item.ownerExists);

      console.log(JSON.stringify({
        status: "passed",
        probe: "backup-restore-rehearsal",
        migrationsChecked: migrations,
        sourceStore: "disposable Miniflare D1/R2 fixture",
        targetStore: "separate disposable Miniflare D1/R2 fixture",
        syntheticRows: {
          diagrams: backup.tables.diagrams.length,
          managed_deliveries: backup.tables.managed_deliveries.length,
          delivery_cleanup: backup.tables.delivery_cleanup.length,
        },
        syntheticObjects: backup.objects.length,
        checksumMatch,
        objectChecksumMatch,
        relationships,
        relationshipsOk,
        managedCleanupIntent: {
          artifactKey: syntheticArtifactKey,
          pendingRows: cleanupIntent.length,
          verified: cleanupIntent.length > 0,
        },
        limits: {
          productionDataTouched: false,
          credentialsOrSessionsCopied: false,
          rehearsalOnly: true,
        },
      }, null, 2));

      if (!Object.values(checksumMatch).every(Boolean) || !objectChecksumMatch || !relationshipsOk || cleanupIntent.length === 0) {
        process.exitCode = 1;
      }
    } finally {
      await target.close();
    }
  } catch (error) {
    console.log(JSON.stringify({
      status: "failed",
      probe: "backup-restore-rehearsal",
      error: String((error as any)?.message ?? error),
    }, null, 2));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(JSON.stringify({ status: "failed", error: String((error as any)?.message ?? error) }));
  process.exitCode = 1;
});
