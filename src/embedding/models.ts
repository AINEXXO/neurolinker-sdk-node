import { z } from "zod";

// Vector field names may not start with these: the API keeps them for the
// record's own fields (item_*, chunk_*) and document metadata (meta_*).
const RESERVED_VECTOR_PREFIXES = ["item_", "chunk_", "meta_"] as const;
// Chunk fields a load can map by their bare name (`content`, `pages`, ...),
// so a vector may not be named like one of them either.
const CHUNK_RECORD_FIELDS: ReadonlySet<string> = new Set([
  "id",
  "content",
  "header_path",
  "file_name",
  "pages",
  "document_id",
  "token_count",
  "chunk_index",
]);

/** Item types of a chunk, each embedded by its own `Content` blocks. */
export const EmbeddingContentType = z.enum(["text", "table", "chart", "image"]);
export type EmbeddingContentType = z.infer<typeof EmbeddingContentType>;

/**
 * Every item type takes the same inputs: the item's `content` and
 * `description`, and the chunk's `header_path`. A text item has no
 * description, so that input adds nothing to a text vector.
 */
export const EMBEDDING_INPUTS = ["content", "description", "header_path"] as const;
export type EmbeddingInput = (typeof EMBEDDING_INPUTS)[number];
const ALLOWED_INPUTS: ReadonlySet<string> = new Set(EMBEDDING_INPUTS);

// Typed vector options and their wire names. Any other key is a provider
// parameter (e.g. `dimensions`) and is sent exactly as written.
const VECTOR_WIRE_NAMES = {
  vectorType: "vector_type",
  fieldName: "field_name",
  modelName: "model_name",
  apiKey: "api_key",
  batchSize: "batch_size",
} as const;
const WIRE_TO_CAMEL: ReadonlyMap<string, string> = new Map(
  Object.entries(VECTOR_WIRE_NAMES).map(([camel, wire]) => [wire, camel]),
);

/**
 * One dense or sparse vector to compute. Keys other than the typed ones are
 * passed through unchanged to the embedding provider as model parameters
 * (e.g. `dimensions: 1024`, `input_type: "document"`), as the API allows.
 * `batchSize` (positive integer) sets how many inputs go in one provider call
 * (server default 96).
 */
export const EmbeddingVector = z
  .object({
    vectorType: z.enum(["dense", "sparse"]),
    fieldName: z.string().superRefine((v, ctx) => {
      const reserved = RESERVED_VECTOR_PREFIXES.find((prefix) => v.startsWith(prefix));
      if (reserved !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `fieldName cannot start with '${reserved}' - reserved namespace for internal fields. Got: '${v}'`,
        });
      } else if (CHUNK_RECORD_FIELDS.has(v)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `fieldName '${v}' is reserved for chunk record fields and cannot be used as a vector name.`,
        });
      }
    }),
    modelName: z.string(),
    apiKey: z.string().optional(),
    batchSize: z.number().int().positive().optional(),
  })
  .passthrough()
  .superRefine((value, ctx) => {
    // A wire name next to (or instead of) its typed option would bypass
    // validation or send the field twice.
    for (const key of Object.keys(value)) {
      const camel = WIRE_TO_CAMEL.get(key);
      if (camel !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `use '${camel}' instead of '${key}'`,
        });
      }
    }
  });

/**
 * One embedding block: the item type to embed, the `inputs` its vectors are
 * computed from (any of `content`, `description`, `header_path`) and the
 * vectors to compute.
 */
export const Content = z
  .object({
    contentType: EmbeddingContentType,
    inputs: z.array(z.string()).min(1, "inputs must contain at least one field"),
    vectors: z.array(EmbeddingVector).min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    const invalid = Array.from(new Set(value.inputs.filter((i) => !ALLOWED_INPUTS.has(i)))).sort();
    if (invalid.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["inputs"],
        message: `Invalid inputs for contentType '${value.contentType}': ${invalid.join(", ")}. Allowed inputs: ${[...EMBEDDING_INPUTS].sort().join(", ")}`,
      });
    }
  });

export type EmbeddingVectorInput = z.input<typeof EmbeddingVector>;
export type ContentInput = z.input<typeof Content>;

function embeddingVectorToPayload(parsed: z.infer<typeof EmbeddingVector>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (value === undefined) continue;
    const wire = (VECTOR_WIRE_NAMES as Record<string, string>)[key];
    out[wire ?? key] = value;
  }
  return out;
}

/** `fieldName` values used by more than one vector of the request, sorted. */
export function duplicateFieldNames(parsed: Array<z.infer<typeof Content>>): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const content of parsed) {
    for (const vector of content.vectors) {
      if (seen.has(vector.fieldName)) duplicates.add(vector.fieldName);
      seen.add(vector.fieldName);
    }
  }
  return Array.from(duplicates).sort();
}

export function contentToPayload(parsed: z.infer<typeof Content>): Record<string, unknown> {
  return {
    content_type: parsed.contentType,
    inputs: parsed.inputs,
    vectors: parsed.vectors.map(embeddingVectorToPayload),
  };
}
