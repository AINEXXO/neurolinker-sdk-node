import { z } from "zod";

// Vector field names may not start with these: the API keeps them for the
// record's own fields (item_*, chunk_*) and document metadata (meta_*).
const RESERVED_VECTOR_PREFIXES = ["item_", "chunk_", "meta_"] as const;
const ALLOWED_INPUTS_BY_CONTENT_TYPE = {
  text: new Set(["content", "header_path"]),
  image: new Set(["description", "extracted_text", "image_base64", "legend", "header_path"]),
  table: new Set(["content", "description", "data", "legend", "header_path"]),
} as const;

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
    fieldName: z.string().refine((v) => {
      for (const reserved of RESERVED_VECTOR_PREFIXES) {
        if (v.startsWith(reserved)) return false;
      }
      return true;
    }, `fieldName cannot start with reserved prefixes (${RESERVED_VECTOR_PREFIXES.join(", ")})`),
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

export const Content = z
  .object({
    contentType: z.enum(["text", "image", "table"]),
    inputs: z.array(z.string()).min(1, "inputs must contain at least one field"),
    vectors: z.array(EmbeddingVector).min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    const allowed = ALLOWED_INPUTS_BY_CONTENT_TYPE[value.contentType];
    for (const input of value.inputs) {
      if (!allowed.has(input as never)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["inputs"],
          message: `Invalid input '${input}' for contentType '${value.contentType}'. Allowed inputs: ${Array.from(allowed).join(", ")}`,
        });
      }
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
