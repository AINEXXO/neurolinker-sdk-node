import { z } from "zod";
import { NeuroLinkerConfigError } from "../errors.js";

/**
 * Abstract scalar dtypes: `date` is an ISO `YYYY-MM-DD` date, `array` a list
 * of text, `number_array` a list of numbers.
 */
export const ScalarDType = z.enum([
  "text",
  "int",
  "float",
  "bool",
  "date",
  "array",
  "number_array",
  "json",
]);
export type ScalarDType = z.infer<typeof ScalarDType>;

/** Abstract field dtypes: the scalar ones plus the two vector kinds. */
export const DType = z.enum([...ScalarDType.options, "dense_vector", "sparse_vector"]);
export type DType = z.infer<typeof DType>;

const VECTOR_DTYPES: ReadonlySet<DType> = new Set(["dense_vector", "sparse_vector"]);

export const Distance = z.enum(["cosine", "dot", "euclidean"]);
export type Distance = z.infer<typeof Distance>;

export const FieldDef = z
  .object({
    name: z.string().min(1, "Field name cannot be empty"),
    dtype: DType,
    dim: z.number().int().min(1).optional(),
    distance: Distance.optional(),
    isPrimary: z.boolean().default(false),
    /** Scalar, non-primary fields only: records may leave the field empty
     * (e.g. a document metadata value the document does not contain). */
    nullable: z.boolean().default(false),
    options: z.record(z.unknown()).default({}),
  })
  .strict()
  .superRefine((field, ctx) => {
    if (field.nullable && (VECTOR_DTYPES.has(field.dtype) || field.isPrimary)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["nullable"],
        message: `Field '${field.name}': only non-primary scalar fields can be nullable`,
      });
    }
    if (field.distance !== undefined && field.dtype !== "dense_vector") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Field '${field.name}': distance is only valid for dense_vector fields`,
      });
    }
    if (field.dtype === "dense_vector" && (field.dim === undefined || field.dim <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Field '${field.name}': dense_vector requires dim > 0`,
      });
    }
  });

export const CollectionSchema = z
  .object({
    name: z.string().min(1, "Collection name cannot be empty"),
    fields: z.array(FieldDef).min(1),
    description: z.string().default(""),
    options: z.record(z.unknown()).default({}),
  })
  .strict()
  .superRefine((coll, ctx) => {
    const names = coll.fields.map((f) => f.name);
    if (new Set(names).size !== names.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate field names in collection",
      });
    }
    const primaries = coll.fields.filter((f) => f.isPrimary);
    if (primaries.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Collection can have at most one primary key field",
      });
    }
  });

/** Vector databases the API can load into. */
export const VectorDBProvider = z.enum(["milvus", "pinecone", "qdrant"]);
export type VectorDBProvider = z.infer<typeof VectorDBProvider>;

/**
 * Connection to your vector database. `uri` is the cluster endpoint;
 * `provider` is detected from its domain when omitted. `namespace` is the
 * Milvus database or the Pinecone namespace (Qdrant: leave it empty).
 */
export const VectorDBConfig = z
  .object({
    uri: z.string().min(1, "uri cannot be empty"),
    provider: VectorDBProvider.optional(),
    apiKey: z.string().optional(),
    namespace: z.string().optional(),
    timeout: z.number().int().default(300),
  })
  .strict();

/** Record keys that no longer exist, with what to map instead (same messages
 * as the API). */
const REMOVED_RECORD_SOURCES: ReadonlyMap<string, string> = new Map([
  ["item_content", "'item_content' was removed: map 'chunk_content', the text an LLM reads."],
  ["item_token_count", "'item_token_count' was removed: map 'chunk_token_count'."],
  [
    "embedding_items.content",
    "'embedding_items.content' was removed: map 'content', the text an LLM reads.",
  ],
  ["embedding_items.token_count", "'embedding_items.token_count' was removed: map 'token_count'."],
]);

/**
 * How one collection field is filled from the loaded records. `name` is the
 * field in the collection; `source` is a record key: `item_*` (the embedded
 * item), `chunk_*` (its chunk), `meta_*` (document metadata) or a vector name,
 * or the same as a dotted path (`embedding_items.id`, `content`,
 * `metadata.<field>`, `embedding_items.vectors.<name>`).
 */
export const FieldMapping = z
  .object({
    name: z.string().min(1, "must be a non-empty string"),
    source: z
      .string()
      .min(1, "must be a non-empty string")
      .superRefine((source, ctx) => {
        const removed = REMOVED_RECORD_SOURCES.get(source);
        if (removed !== undefined) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: removed });
        }
      }),
    /** Optional dtype of the target field. A scalar dtype turns on value
     * conversion, the same for every provider (dates to YYYY-MM-DD, arrays to
     * a list of text, ...); a value that cannot be converted is stored as an
     * empty field. `dense_vector` / `sparse_vector` may be set on vector
     * fields. */
    dtype: DType.optional(),
  })
  .strict();

export type FieldDefInput = z.input<typeof FieldDef>;
export type CollectionSchemaInput = z.input<typeof CollectionSchema>;
export type VectorDBConfigInput = z.input<typeof VectorDBConfig>;
export type FieldMappingInput = z.input<typeof FieldMapping>;

export function toFieldDefPayload(f: z.infer<typeof FieldDef>): Record<string, unknown> {
  const out: Record<string, unknown> = {
    name: f.name,
    dtype: f.dtype,
    is_primary: f.isPrimary,
    options: f.options,
  };
  if (f.dtype === "dense_vector") {
    out.distance = f.distance ?? "cosine";
  } else if (f.distance !== undefined) {
    out.distance = f.distance;
  }
  if (f.dim !== undefined) out.dim = f.dim;
  if (f.nullable) out.nullable = true;
  return out;
}

export function toCollectionSchemaPayload(
  parsed: z.infer<typeof CollectionSchema>,
): Record<string, unknown> {
  return {
    name: parsed.name,
    fields: parsed.fields.map(toFieldDefPayload),
    description: parsed.description,
    options: parsed.options,
  };
}

export function toVectorDBConfigPayload(
  parsed: z.infer<typeof VectorDBConfig>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    endpoint: parsed.uri,
    timeout: parsed.timeout,
  };
  if (parsed.provider !== undefined) out.provider = parsed.provider;
  if (parsed.apiKey !== undefined) out.api_key = parsed.apiKey;
  if (parsed.namespace) out.namespace = parsed.namespace;
  return out;
}

/**
 * The database/namespace of a call: `vectorDbConfig.namespace`, or the older
 * `database` argument. Giving both with different values is an error.
 */
export function resolveNamespace(
  parsed: z.infer<typeof VectorDBConfig>,
  database: string | undefined,
): z.infer<typeof VectorDBConfig> {
  const namespace = parsed.namespace || "";
  const legacy = database || "";
  if (namespace && legacy && namespace !== legacy) {
    throw new NeuroLinkerConfigError(
      `Give the database once: vectorDbConfig.namespace is '${namespace}' but database is '${legacy}'.`,
    );
  }
  return { ...parsed, namespace: namespace || legacy || undefined };
}

export function toFieldMappingPayload(
  parsed: z.infer<typeof FieldMapping>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    destination_field: parsed.name,
    source_field: parsed.source,
  };
  if (parsed.dtype !== undefined) out.dtype = parsed.dtype;
  return out;
}
