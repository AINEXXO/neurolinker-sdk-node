import { beforeAll, describe, expect, it } from "vitest";
import {
  NeuroLinker,
  type CollectionSchemaInput,
  type FieldMappingInput,
  type VectorDBConfigInput,
} from "../../src/index.js";
import { waitForTerminalStatus } from "../../src/polling.js";
import { LIVE } from "../e2e_helpers.js";
import { EMBEDDING_FIELD } from "../live_support.js";

const VECTOR_DB_URI = process.env.NEUROLINKER_TEST_VECTOR_DB_URI;
const VECTOR_DB_API_KEY = process.env.NEUROLINKER_TEST_VECTOR_DB_API_KEY;
const VECTOR_DIM = Number(process.env.NEUROLINKER_TEST_VECTOR_DIM || "1024");

const RUN = !!(LIVE && VECTOR_DB_URI && VECTOR_DB_API_KEY);

// Fixed name: the SDK cannot delete collections and the Zilliz free tier allows
// five. Sharing it between concurrent runs is safe: each run loads its own
// bucket, whose chunks have their own ids.
const COLLECTION_NAME = "sdk_e2e_stable";

function buildCollection(name: string): CollectionSchemaInput {
  return {
    name,
    description: "SDK E2E test collection",
    fields: [
      { name: "chunk_id", dtype: "text", isPrimary: true },
      { name: "content", dtype: "text" },
      { name: "text_dense", dtype: "dense_vector", dim: VECTOR_DIM },
    ],
  };
}

function buildVdbConfig(): VectorDBConfigInput {
  return { uri: VECTOR_DB_URI!, apiKey: VECTOR_DB_API_KEY! };
}

function buildFieldMappings(): FieldMappingInput[] {
  return [
    { name: "chunk_id", source: "item_id" },
    { name: "content", source: "chunk_content" },
    { name: "text_dense", source: EMBEDDING_FIELD },
  ];
}

describe("e2e vector_store — full flow", () => {
  let client: NeuroLinker | undefined;

  beforeAll(async () => {
    if (!RUN) return;
    client = NeuroLinker.fromEnv();
  });

  it.skipIf(!RUN)(
    "create collection → submit load job → wait until completed",
    { timeout: 1_200_000 },
    async () => {
      const c = client!;
      const createResp = await c.vectorStore.collections.create({
        collection: buildCollection(COLLECTION_NAME),
        vectorDbConfig: buildVdbConfig(),
      });
      expect(typeof createResp).toBe("object");
      expect((createResp as any).success).toBe(true);
      console.log(
        `[vector_store e2e] collection ${COLLECTION_NAME} created (already_existed=${(createResp as any).already_existed})`,
      );

      const submit = await c.vectorStore.jobs.create({
        bucketUid: LIVE!.buckets.vector,
        collectionName: COLLECTION_NAME,
        fieldMappings: buildFieldMappings(),
        vectorDbConfig: buildVdbConfig(),
      });
      const jobUid = (submit as Record<string, unknown>).job_uid as string;
      expect(typeof jobUid).toBe("string");
      expect(jobUid.length).toBeGreaterThan(0);
      console.log(`[vector_store e2e] submitted load job ${jobUid}`);

      // Strict wait: only "completed" is acceptable.
      const final = await waitForTerminalStatus<Record<string, unknown>>({
        fetchStatus: () => c.vectorStore.jobs.get(LIVE!.buckets.vector, jobUid),
        extractStatus: (r) => {
          const s = (r as Record<string, unknown>).status;
          return typeof s === "string" ? s : undefined;
        },
        timeoutS: 1100,
        pollIntervalS: 2,
        pollMaxIntervalS: 10,
        terminalStates: new Set(["completed", "failed"]),
        identifier: `vector-load job ${jobUid}`,
      });
      console.log(
        `[vector_store e2e] final status: ${(final as any).status}; ` +
          `collection_name: ${(final as any).collection_name}`,
      );
      expect((final as any).status).toBe("completed");
      expect((final as any).collection_name).toBe(COLLECTION_NAME);
    },
  );
});
