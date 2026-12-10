import { z } from "zod";

/** tiktoken encodings the API accepts (OpenAI `text-embedding-*` models). */
export const TIKTOKEN_ENCODINGS = ["cl100k_base", "o200k_base"] as const;
/** Server default chunk size, in tokens, used when `chunkSize` is omitted. */
export const DEFAULT_CHUNK_SIZE = 512;
/** Smallest `chunkSize` the API accepts, in tokens. */
export const MIN_CHUNK_SIZE = 16;
/** Largest `chunkSize` the API accepts, in tokens. */
export const MAX_CHUNK_SIZE = 8192;

// Hugging Face repository id ("org/model" or "model"), as the API checks it.
// Python's `\w` is Unicode-aware, hence the `u` flag and the letter/number classes.
const HF_REPO_ID = /^[A-Za-z0-9][\p{L}\p{N}_.-]{0,95}(\/[\p{L}\p{N}_.-]{1,96})?$/u;

/**
 * Tokenizer that measures chunk sizes; match it to the embedding model.
 * `provider` is `"huggingface"` (default, any Hugging Face Hub tokenizer, name
 * is a repository id such as `BAAI/bge-m3`) or `"tiktoken"` (name is
 * `cl100k_base` or `o200k_base`). Omit the tokenizer to use the server default,
 * huggingface `BAAI/bge-m3`.
 */
export const TokenizerConfig = z
  .object({
    provider: z.enum(["huggingface", "tiktoken"]).default("huggingface"),
    name: z.string(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.provider === "tiktoken") {
      if (!(TIKTOKEN_ENCODINGS as readonly string[]).includes(value.name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["name"],
          message: `tiktoken encoding must be one of ${JSON.stringify(TIKTOKEN_ENCODINGS)}`,
        });
      }
    } else if (!HF_REPO_ID.test(value.name)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Hugging Face tokenizer name must be a repository id like 'org/model'",
      });
    }
  });

const chunkSize = z.number().int().min(MIN_CHUNK_SIZE).max(MAX_CHUNK_SIZE).optional();

/** Options valid for every method. Omitted values use the server defaults. */
const commonOptions = {
  tokenizer: TokenizerConfig.optional(),
  parseFigures: z.boolean().optional(),
  parseTables: z.boolean().optional(),
  parseHeaders: z.boolean().optional(),
  parseFooters: z.boolean().optional(),
  /** `request_uid` of a markdown field extraction run on this bucket; the
   * vector load joins its per-document fields on every record. */
  metadataRequestUid: z.string().optional(),
};

const overlapOptions = {
  ...commonOptions,
  chunkSize,
  chunkOverlap: z.number().int().min(0).optional(),
};

const recursiveBase = z.object({ method: z.literal("recursive"), ...overlapOptions }).strict();
const fixedSizeBase = z.object({ method: z.literal("fixed_size"), ...overlapOptions }).strict();
const sentenceBase = z.object({ method: z.literal("sentence"), ...overlapOptions }).strict();
const markdownHeaderBase = z
  .object({
    method: z.literal("markdown_header"),
    ...commonOptions,
    headingLevel: z.number().int().min(1).max(6).optional(),
    chunkSize,
  })
  .strict();
const byTitleBase = z
  .object({
    method: z.literal("by_title"),
    ...commonOptions,
    chunkSize,
    minChunkSize: z.number().int().min(0).optional(),
  })
  .strict();

/**
 * Reject a value that is not below the effective chunk size: the given
 * `chunkSize` or the server default, as the server resolves it.
 */
function checkBelowChunkSize(
  field: "chunkOverlap" | "minChunkSize",
  value: number | undefined,
  size: number | undefined,
  ctx: z.RefinementCtx,
): void {
  const effective = size ?? DEFAULT_CHUNK_SIZE;
  if (value !== undefined && value >= effective) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [field],
      message: `${field} (${value}) must be less than chunkSize (${effective})`,
    });
  }
}

type ParsedBase =
  | z.infer<typeof recursiveBase>
  | z.infer<typeof fixedSizeBase>
  | z.infer<typeof sentenceBase>
  | z.infer<typeof markdownHeaderBase>
  | z.infer<typeof byTitleBase>;

function refineChunking(value: ParsedBase, ctx: z.RefinementCtx): void {
  switch (value.method) {
    case "recursive":
    case "fixed_size":
    case "sentence":
      checkBelowChunkSize("chunkOverlap", value.chunkOverlap, value.chunkSize, ctx);
      return;
    case "by_title":
      checkBelowChunkSize("minChunkSize", value.minChunkSize, value.chunkSize, ctx);
      return;
    case "markdown_header":
      return;
  }
}

/** Splits on the largest boundary that fits (paragraph, line, sentence, word)
 * and packs the pieces up to `chunkSize` tokens, with token overlap.
 * General-purpose default. */
export const RecursiveConfig = recursiveBase.superRefine(refineChunking);

/** Windows of exactly `chunkSize` tokens with token overlap, cut anywhere in
 * the text. Figures and tables are kept whole. */
export const FixedSizeConfig = fixedSizeBase.superRefine(refineChunking);

/** Packs whole sentences up to `chunkSize` tokens, with whole-sentence
 * overlap. A sentence is only cut when it alone exceeds the chunk size. */
export const SentenceConfig = sentenceBase.superRefine(refineChunking);

/** One chunk per section at `headingLevel`; deeper sections stay with their
 * parent, oversized sections are split to fit `chunkSize`. */
export const MarkdownHeaderConfig = markdownHeaderBase.superRefine(refineChunking);

/** A new chunk at every heading; sections are combined while the chunk is
 * below `minChunkSize` and the result fits `chunkSize`. */
export const ByTitleConfig = byTitleBase.superRefine(refineChunking);

/** Chunking configuration, discriminated on `method`. */
export const ChunkingConfig = z
  .discriminatedUnion("method", [
    recursiveBase,
    fixedSizeBase,
    sentenceBase,
    markdownHeaderBase,
    byTitleBase,
  ])
  .superRefine(refineChunking);

export type ChunkingMethod = z.infer<typeof ChunkingConfig>["method"];
export type TokenizerConfigInput = z.input<typeof TokenizerConfig>;
export type RecursiveConfigInput = z.input<typeof RecursiveConfig>;
export type FixedSizeConfigInput = z.input<typeof FixedSizeConfig>;
export type SentenceConfigInput = z.input<typeof SentenceConfig>;
export type MarkdownHeaderConfigInput = z.input<typeof MarkdownHeaderConfig>;
export type ByTitleConfigInput = z.input<typeof ByTitleConfig>;
export type ChunkingConfigInput = z.input<typeof ChunkingConfig>;

/** Convert a parsed config to the snake_case wire body; omitted values stay omitted. */
export function toChunkingPayload(
  parsed: z.infer<typeof ChunkingConfig>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { method: parsed.method };
  if (parsed.tokenizer !== undefined) {
    out.tokenizer = { provider: parsed.tokenizer.provider, name: parsed.tokenizer.name };
  }
  if (parsed.parseFigures !== undefined) out.parse_figures = parsed.parseFigures;
  if (parsed.parseTables !== undefined) out.parse_tables = parsed.parseTables;
  if (parsed.parseHeaders !== undefined) out.parse_headers = parsed.parseHeaders;
  if (parsed.parseFooters !== undefined) out.parse_footers = parsed.parseFooters;
  if (parsed.metadataRequestUid !== undefined) {
    out.metadata_request_uid = parsed.metadataRequestUid;
  }
  if (parsed.chunkSize !== undefined) out.chunk_size = parsed.chunkSize;

  switch (parsed.method) {
    case "recursive":
    case "fixed_size":
    case "sentence":
      if (parsed.chunkOverlap !== undefined) out.chunk_overlap = parsed.chunkOverlap;
      break;
    case "markdown_header":
      if (parsed.headingLevel !== undefined) out.heading_level = parsed.headingLevel;
      break;
    case "by_title":
      if (parsed.minChunkSize !== undefined) out.min_chunk_size = parsed.minChunkSize;
      break;
  }
  return out;
}
