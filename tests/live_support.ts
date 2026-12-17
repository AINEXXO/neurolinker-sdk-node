// Helpers and types shared by the live tests and tests/live_setup.ts.
// No runtime import from "vitest" here: live_setup.ts runs in the main process.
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
