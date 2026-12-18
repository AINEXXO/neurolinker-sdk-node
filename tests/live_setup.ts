// Vitest globalSetup for the live tests (vitest.live.config.ts).
//
// A full extraction takes minutes on the shared dev backend, so the live tests
// do not submit their own: this setup makes one per run and provides it to
// every test file. Tests that change pipeline state get buckets created for
// this run only, so two CI runs never re-chunk each other's data.
import "dotenv/config";
import { randomUUID } from "node:crypto";
import type { GlobalSetupContext } from "vitest/node";
import { NeuroLinker, extractDocumentIds, extractRequestUid } from "../src/index.js";
import {
  type LiveState,
  dropStaleTestCollections,
  pickTextDenseModel,
  textDenseEmbeddings,
} from "./live_support.js";

// The one long wait of the run, so it does not use the per-test timeout.
const SHARED_EXTRACTION_TIMEOUT_S = 1800;

// Names every resource this run creates, so leftovers can be traced to a run.
const RUN_TAG = process.env.GITHUB_RUN_ID || randomUUID().slice(0, 8);

export default async function setup({ provide }: GlobalSetupContext) {
  const pdfUrl = process.env.NEUROLINKER_TEST_PDF_URL;
  if (!process.env.NEUROLINKER_API_KEY || !pdfUrl) {
    provide("live", null);
    return;
  }

  // Drop the vector-store test collections a killed earlier run left behind.
  const vectorDbUri = process.env.NEUROLINKER_TEST_VECTOR_DB_URI;
  const vectorDbApiKey = process.env.NEUROLINKER_TEST_VECTOR_DB_API_KEY;
  if (vectorDbUri && vectorDbApiKey) {
    try {
      const dropped = await dropStaleTestCollections(vectorDbUri, vectorDbApiKey);
      if (dropped.length) console.log(`[live setup] dropped stale test collections: ${dropped}`);
    } catch (e) {
      console.warn("[live setup] could not drop stale test collections:", e);
    }
  }

  const client = NeuroLinker.fromEnv({ timeoutS: SHARED_EXTRACTION_TIMEOUT_S });

  const submit = await client.extraction.extract({
    urls: [pdfUrl],
    alias: `sdk-e2e-${RUN_TAG}`,
    description: "SDK live test suite: shared extraction",
  });
  const requestUid = extractRequestUid(submit);
  const final = await client.extraction.waitForRequest(requestUid, {
    timeoutS: SHARED_EXTRACTION_TIMEOUT_S,
  });
  if (final.status !== "completed") {
    throw new Error(`Shared extraction did not complete: ${JSON.stringify(final)}`);
  }
  const documentIds = extractDocumentIds(final);
  if (documentIds.length === 0) {
    throw new Error(`Shared extraction returned no document ids: ${JSON.stringify(final)}`);
  }

  const created: string[] = [];
  const deleteBuckets = async () => {
    for (const bucketUid of created) {
      try {
        await client.management.buckets.delete(bucketUid);
      } catch (e) {
        console.warn(`[live setup] could not delete bucket ${bucketUid}:`, e);
      }
    }
  };

  const createBucket = async (label: string): Promise<string> => {
    const resp = await client.management.buckets.create({ name: `sdk-e2e-${label}-${RUN_TAG}` });
    const bucketUid = resp.bucket_uid as string;
    created.push(bucketUid);
    await client.management.buckets.addSources(bucketUid, {
      sources: [{ requestUid, docUids: documentIds }],
    });
    return bucketUid;
  };

  const chunk = async (bucketUid: string) => {
    const submit = await client.chunking.jobs.create({
      bucketUid,
      chunking: { method: "recursive", chunkSize: 512, chunkOverlap: 64 },
    });
    const done = await client.chunking.jobs.wait(bucketUid, submit.job_uid as string);
    if (done.status !== "completed") {
      throw new Error(`Chunking did not complete: ${JSON.stringify(done)}`);
    }
  };

  const embed = async (bucketUid: string) => {
    const model = pickTextDenseModel(await client.embedding.listModels());
    const submit = await client.embedding.jobs.create({
      bucketUid,
      embeddings: textDenseEmbeddings(model),
    });
    const done = await client.embedding.jobs.wait(bucketUid, submit.job_uid as string);
    if (done.status !== "completed") {
      throw new Error(`Embedding did not complete: ${JSON.stringify(done)}`);
    }
  };

  try {
    // Vitest runs test files in parallel, so each kind of mutating test gets
    // its own bucket: embedding never runs on a bucket that is being chunked,
    // and the vector load never reads embeddings that are being rewritten.
    const chunkingBucket = await createBucket("chunking");
    const embeddingBucket = await createBucket("embedding");
    await chunk(embeddingBucket);
    const vectorBucket = await createBucket("vector");
    await chunk(vectorBucket);
    await embed(vectorBucket);

    const live: LiveState = {
      requestUid,
      documentIds,
      buckets: { chunking: chunkingBucket, embedding: embeddingBucket, vector: vectorBucket },
    };
    provide("live", live);
  } catch (e) {
    await deleteBuckets();
    throw e;
  }

  return deleteBuckets;
}
