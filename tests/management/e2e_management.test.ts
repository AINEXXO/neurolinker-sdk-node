import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { NeuroLinker } from "../../src/index.js";

const TOKEN = process.env.NEUROLINKER_API_KEY;

function uniqueName(prefix: string): string {
  return `${prefix}-${randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

describe("e2e management — buckets CRUD", () => {
  it.skipIf(!TOKEN)("create / get / list / delete a bucket", async () => {
    const client = NeuroLinker.fromEnv();
    const name = uniqueName("sdk-e2e-bucket");
    let bucketUid: string | undefined;

    try {
      const created = await client.management.buckets.create({ name });
      bucketUid = (created as Record<string, unknown>).bucket_uid as string;
      expect(typeof bucketUid).toBe("string");
      expect(bucketUid.length).toBeGreaterThan(0);

      const got = await client.management.buckets.get(bucketUid);
      expect((got as any).bucket_uid).toBe(bucketUid);
      expect((got as any).name).toBe(name);

      const listed = await client.management.buckets.list();
      const buckets = (listed as any).buckets;
      expect(Array.isArray(buckets)).toBe(true);
      const found = (buckets as Array<Record<string, unknown>>).some(
        (b) => b && typeof b === "object" && b.bucket_uid === bucketUid,
      );
      expect(found).toBe(true);
    } finally {
      if (bucketUid) {
        await client.management.buckets.delete(bucketUid);
      }
    }
  });
});

describe("e2e management - bucket rename and document removal", () => {
  it.skipIf(!TOKEN)("renames a bucket and removes a document link (no-op on an empty bucket)", async () => {
    const client = NeuroLinker.fromEnv();
    let bucketUid: string | undefined;

    try {
      const created = await client.management.buckets.create({ name: uniqueName("sdk-e2e-rename") });
      bucketUid = (created as Record<string, unknown>).bucket_uid as string;

      const newName = uniqueName("sdk-e2e-renamed");
      const renamed = await client.management.buckets.rename(bucketUid, { name: newName });
      expect((renamed as any).bucket_uid).toBe(bucketUid);
      expect((renamed as any).name).toBe(newName);
      const got = await client.management.buckets.get(bucketUid);
      expect((got as any).name).toBe(newName);

      // A request the bucket does not hold: the API accepts the body and
      // changes nothing (204), so this checks the DELETE-with-body contract.
      const removed = await client.management.buckets.removeDocument(bucketUid, {
        requestUid: randomUUID(),
        docUid: randomUUID(),
      });
      expect(removed).toBeUndefined();
      const after = await client.management.buckets.get(bucketUid);
      expect((after as any).sources ?? []).toEqual([]);
    } finally {
      if (bucketUid) {
        await client.management.buckets.delete(bucketUid);
      }
    }
  });
});

describe("e2e management - external keys", () => {
  it.skipIf(!TOKEN)("lists saved keys and deletes a missing key idempotently", async () => {
    const client = NeuroLinker.fromEnv();

    const listed = await client.management.externalKeys.list();
    const keys = (listed as any).keys;
    expect(Array.isArray(keys)).toBe(true);
    for (const key of keys as Array<Record<string, unknown>>) {
      expect(typeof key.name).toBe("string");
      expect(["vector_db", "embedding"]).toContain(key.kind);
    }

    // Never touch a real key: delete a name that cannot exist (204, idempotent).
    const missing = uniqueName("sdk-e2e-missing-key");
    await expect(client.management.externalKeys.delete(missing)).resolves.toBeUndefined();
  });
});
