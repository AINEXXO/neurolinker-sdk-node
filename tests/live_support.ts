// Helpers and types shared by the live tests and tests/live_setup.ts.
// No runtime import from "vitest" here: live_setup.ts runs in the main process.
import { randomUUID } from "node:crypto";
import type { ContentInput } from "../src/index.js";

/** What tests/live_setup.ts creates once per live run. */
export interface LiveState {
  /** The one full extraction of NEUROLINKER_TEST_PDF_URL that every live test reads. */
  requestUid: string;
  documentIds: string[];
  /** Buckets of that extraction, created for this run only and deleted after it. */
  buckets: {
    /** Not chunked yet. The chunking tests chunk it. */
    chunking: string;
    /** Chunked once. The embedding tests embed it. */
    embedding: string;
    /** Chunked and embedded with EMBEDDING_FIELD. The vector-store tests load it. */
    vector: string;
  };
}

declare module "vitest" {
  export interface ProvidedContext {
    /** null when the live variables are not set: the live tests then skip. */
    live: LiveState | null;
  }
}

/** Vector field written by the embedding tests and setup, read by the vector-store tests. */
export const EMBEDDING_FIELD = "text_dense_e2e";

export interface BackendModel {
  name: string;
  vector_types?: string[];
}

/** Return the first internal embedding model with dense text vectors. */
export function pickTextDenseModel(payload: Record<string, unknown>): BackendModel {
  const models = payload.models as BackendModel[] | undefined;
  if (!Array.isArray(models) || models.length === 0) {
    throw new Error(`No internal embedding models returned: ${JSON.stringify(payload)}`);
  }
  const found = models.find((m) => (m.vector_types ?? []).includes("dense"));
  if (!found) {
    throw new Error(`No model with 'dense' vector_types in: ${JSON.stringify(models)}`);
  }
  return found;
}

export function textDenseEmbeddings(model: BackendModel): ContentInput[] {
  return [
    {
      contentType: "text",
      inputs: ["content"],
      vectors: [{ vectorType: "dense", fieldName: EMBEDDING_FIELD, modelName: model.name }],
    },
  ];
}

// --- Vector DB collections of the live tests --------------------------------
//
// Each vector-store test creates a collection no run has used, so the create
// path really runs, and drops it afterwards. The API cannot drop a collection,
// so the tests call the vector DB's REST API (Milvus / Zilliz v2) directly with
// the test credentials.

export const TEST_COLLECTION_PREFIX = "sdk_e2e_";
/** A killed run leaves its collections behind; the next run drops those older than this. */
export const STALE_TEST_COLLECTION_AGE_S = 2 * 3600;
const TEST_COLLECTION_RE = new RegExp(`^${TEST_COLLECTION_PREFIX}(\\d+)_\\w+$`);

/** A collection name no other test or run uses: `sdk_e2e_<unix seconds>_<label>_<random>`. */
export function newTestCollectionName(label: string): string {
  const clean = label.replace(/[^0-9a-zA-Z_]/g, "_").slice(0, 40);
  const random = randomUUID().replace(/-/g, "").slice(0, 6);
  return `${TEST_COLLECTION_PREFIX}${Math.floor(Date.now() / 1000)}_${clean}_${random}`;
}

async function vectorDbRequest(
  uri: string,
  apiKey: string,
  action: "drop" | "list",
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const resp = await fetch(`${uri.replace(/\/+$/, "")}/v2/vectordb/collections/${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!resp.ok) throw new Error(`Vector DB ${action} failed: HTTP ${resp.status}`);
  const payload = (await resp.json()) as Record<string, unknown>;
  if (payload.code !== 0) throw new Error(`Vector DB ${action} failed: ${JSON.stringify(payload)}`);
  return payload;
}

/** Drop a collection made by the live tests; refuses any other name. */
export async function dropTestCollection(uri: string, apiKey: string, name: string): Promise<void> {
  if (!TEST_COLLECTION_RE.test(name)) {
    throw new Error(`Refusing to drop ${name}: not a live-test collection`);
  }
  await vectorDbRequest(uri, apiKey, "drop", { collectionName: name });
}

/** Drop live-test collections older than STALE_TEST_COLLECTION_AGE_S; returns their names. */
export async function dropStaleTestCollections(uri: string, apiKey: string): Promise<string[]> {
  const now = Date.now() / 1000;
  const names = ((await vectorDbRequest(uri, apiKey, "list", {})).data as string[] | undefined) ?? [];
  const dropped: string[] = [];
  for (const name of names) {
    const match = TEST_COLLECTION_RE.exec(name);
    if (match && now - Number(match[1]) > STALE_TEST_COLLECTION_AGE_S) {
      await dropTestCollection(uri, apiKey, name);
      dropped.push(name);
    }
  }
  return dropped;
}
