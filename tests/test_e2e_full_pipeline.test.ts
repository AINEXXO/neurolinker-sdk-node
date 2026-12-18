import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  NeuroLinker,
  type CollectionSchemaInput,
  type FieldMappingInput,
  type VectorDBConfigInput,
} from "../src/index.js";
import { waitForTerminalStatus } from "../src/polling.js";
import { LIVE } from "./e2e_helpers.js";
import {
  EMBEDDING_FIELD,
  dropTestCollection,
  newTestCollectionName,
  pickTextDenseModel,
  textDenseEmbeddings,
} from "./live_support.js";

const VECTOR_DB_URI = process.env.NEUROLINKER_TEST_VECTOR_DB_URI;
const VECTOR_DB_API_KEY = process.env.NEUROLINKER_TEST_VECTOR_DB_API_KEY;
const VECTOR_DIM = Number(process.env.NEUROLINKER_TEST_VECTOR_DIM || "1024");

const RUN = !!(LIVE && VECTOR_DB_URI && VECTOR_DB_API_KEY);

const STRICT_TERMINAL = new Set(["completed", "failed"]);

describe("e2e full pipeline — extraction → bucket → chunking → embedding → vector_store", () => {
  it.skipIf(!RUN)(
    "runs every module in sequence and verifies each step completes",
    { timeout: 1_800_000 },
    async () => {
      const client = NeuroLinker.fromEnv();
      const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
      const bucketName = `sdk-full-e2e-${suffix}`;
      let bucketUid: string | undefined;
      // A collection no run has used, so the create path really runs; dropped at the end.
      const collectionName = newTestCollectionName("node_full_pipeline");

      try {
        // The session's shared extraction (tests/live_setup.ts): submitting
        // another would add minutes and exercise nothing new.
        const { requestUid, documentIds: docUids } = LIVE!;

        // -----------------------------------------------------------------
        // 1) Bucket — create then link the extraction request
        // -----------------------------------------------------------------
        const created = await client.management.buckets.create({ name: bucketName });
        // A const keeps the narrowed `string` type inside the polling closures;
        // `bucketUid` stays the outer handle for cleanup.
        const bucket = (created as Record<string, unknown>).bucket_uid as string;
        bucketUid = bucket;
        expect(typeof bucket).toBe("string");
        expect(bucket.length).toBeGreaterThan(0);

        await client.management.buckets.addSources(bucket, {
          sources: [{ requestUid, docUids }],
        });
        console.log(`[full e2e] bucket ${bucket} created + sources attached`);

        // -----------------------------------------------------------------
        // 2) Chunking — strict completed
        // -----------------------------------------------------------------
        const chunkSubmit = await client.chunking.jobs.create({
          bucketUid: bucket,
          chunking: { method: "recursive", chunkSize: 512, chunkOverlap: 64 },
        });
        const chunkJobUid = (chunkSubmit as Record<string, unknown>).job_uid as string;
        expect(typeof chunkJobUid).toBe("string");

        const chunkFinal = await waitForTerminalStatus<Record<string, unknown>>({
          fetchStatus: () => client.chunking.jobs.get(bucket, chunkJobUid),
          extractStatus: (r) => {
            const s = (r as Record<string, unknown>).status;
            return typeof s === "string" ? s : undefined;
          },
          timeoutS: 540,
          pollIntervalS: 2,
          pollMaxIntervalS: 10,
          terminalStates: STRICT_TERMINAL,
          identifier: `chunking job ${chunkJobUid}`,
        });
        expect((chunkFinal as any).status).toBe("completed");
        console.log(`[full e2e] chunking ${chunkJobUid} completed`);

        // -----------------------------------------------------------------
        // 3) Embedding — internal text-dense model (no BYOK key)
        // -----------------------------------------------------------------
        const model = pickTextDenseModel(await client.embedding.listModels());
        const embeddings = textDenseEmbeddings(model);
        const embedSubmit = await client.embedding.jobs.create({
          bucketUid: bucket,
          embeddings,
        });
        const embedJobUid = (embedSubmit as Record<string, unknown>).job_uid as string;
        expect(typeof embedJobUid).toBe("string");

        const embedFinal = await waitForTerminalStatus<Record<string, unknown>>({
          fetchStatus: () => client.embedding.jobs.get(bucket, embedJobUid),
          extractStatus: (r) => {
            const s = (r as Record<string, unknown>).status;
            return typeof s === "string" ? s : undefined;
          },
          timeoutS: 1100,
          pollIntervalS: 2,
          pollMaxIntervalS: 10,
          terminalStates: STRICT_TERMINAL,
          identifier: `embedding job ${embedJobUid}`,
        });
        expect((embedFinal as any).status).toBe("completed");
        console.log(`[full e2e] embedding ${embedJobUid} completed`);

        // -----------------------------------------------------------------
        // 4) Vector store — create a new collection + load job
        // -----------------------------------------------------------------
        const collection: CollectionSchemaInput = {
          name: collectionName,
          description: "Cross-module SDK E2E test collection",
          fields: [
            { name: "chunk_id", dtype: "text", isPrimary: true },
            { name: "content", dtype: "text" },
            { name: "text_dense", dtype: "dense_vector", dim: VECTOR_DIM },
          ],
        };
        const vdb: VectorDBConfigInput = { uri: VECTOR_DB_URI!, apiKey: VECTOR_DB_API_KEY! };

        const createResp = await client.vectorStore.collections.create({
          collection,
          vectorDbConfig: vdb,
        });
        expect((createResp as any).success).toBe(true);
        expect((createResp as any).already_existed).toBe(false);

        const fieldMappings: FieldMappingInput[] = [
          { name: "chunk_id", source: "item_id" },
          { name: "content", source: "chunk_content" },
          { name: "text_dense", source: EMBEDDING_FIELD },
        ];
        const loadSubmit = await client.vectorStore.jobs.create({
          bucketUid: bucket,
          collectionName,
          fieldMappings,
          vectorDbConfig: vdb,
        });
        const loadJobUid = (loadSubmit as Record<string, unknown>).job_uid as string;
        expect(typeof loadJobUid).toBe("string");

        const loadFinal = await waitForTerminalStatus<Record<string, unknown>>({
          fetchStatus: () => client.vectorStore.jobs.get(bucket, loadJobUid),
          extractStatus: (r) => {
            const s = (r as Record<string, unknown>).status;
            return typeof s === "string" ? s : undefined;
          },
          timeoutS: 1100,
          pollIntervalS: 2,
          pollMaxIntervalS: 10,
          terminalStates: STRICT_TERMINAL,
          identifier: `vector-load job ${loadJobUid}`,
        });
        expect((loadFinal as any).status).toBe("completed");
        expect((loadFinal as any).collection_name).toBe(collectionName);
        console.log(`[full e2e] vector load ${loadJobUid} completed`);
      } finally {
        // Best-effort cleanup — never raise from teardown.
        try {
          await dropTestCollection(VECTOR_DB_URI!, VECTOR_DB_API_KEY!, collectionName);
        } catch (e) {
          console.warn(`[full e2e cleanup] drop collection ${collectionName}:`, e);
        }
        if (bucketUid) {
          try {
            await client.management.buckets.delete(bucketUid);
            console.log(`[full e2e cleanup] bucket ${bucketUid} deleted`);
          } catch (e) {
            console.warn(`[full e2e cleanup] delete bucket ${bucketUid}:`, e);
          }
        }
      }
    },
  );
});
