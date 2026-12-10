import { describe, expect, it } from "vitest";
import {
  ByTitleConfig,
  ChunkingConfig,
  FixedSizeConfig,
  MarkdownHeaderConfig,
  RecursiveConfig,
  SentenceConfig,
  TokenizerConfig,
  type ChunkingConfigInput,
} from "../../src/index.js";
import { toChunkingPayload } from "../../src/chunking/models.js";

const payload = (input: ChunkingConfigInput) => toChunkingPayload(ChunkingConfig.parse(input));

describe("chunking config - per-method payloads", () => {
  it("recursive: every option maps to snake_case", () => {
    expect(
      payload({
        method: "recursive",
        chunkSize: 1024,
        chunkOverlap: 100,
        tokenizer: { provider: "huggingface", name: "BAAI/bge-m3" },
        parseFigures: false,
        parseTables: true,
        parseHeaders: false,
        parseFooters: true,
        metadataRequestUid: "req-meta-1",
      }),
    ).toEqual({
      method: "recursive",
      chunk_size: 1024,
      chunk_overlap: 100,
      tokenizer: { provider: "huggingface", name: "BAAI/bge-m3" },
      parse_figures: false,
      parse_tables: true,
      parse_headers: false,
      parse_footers: true,
      metadata_request_uid: "req-meta-1",
    });
  });

  it("fixed_size: chunk size and overlap", () => {
    expect(payload({ method: "fixed_size", chunkSize: 256, chunkOverlap: 32 })).toEqual({
      method: "fixed_size",
      chunk_size: 256,
      chunk_overlap: 32,
    });
  });

  it("sentence: tiktoken tokenizer", () => {
    expect(
      payload({
        method: "sentence",
        chunkSize: 400,
        tokenizer: { provider: "tiktoken", name: "cl100k_base" },
      }),
    ).toEqual({
      method: "sentence",
      chunk_size: 400,
      tokenizer: { provider: "tiktoken", name: "cl100k_base" },
    });
  });

  it("markdown_header: heading level and chunk size", () => {
    expect(payload({ method: "markdown_header", headingLevel: 3, chunkSize: 2048 })).toEqual({
      method: "markdown_header",
      heading_level: 3,
      chunk_size: 2048,
    });
  });

  it("by_title: chunk size and minimum chunk size", () => {
    expect(payload({ method: "by_title", chunkSize: 800, minChunkSize: 200 })).toEqual({
      method: "by_title",
      chunk_size: 800,
      min_chunk_size: 200,
    });
  });

  it.each(["recursive", "fixed_size", "sentence", "markdown_header", "by_title"] as const)(
    "%s with no options sends only the method (server defaults)",
    (method) => {
      expect(payload({ method })).toEqual({ method });
    },
  );

  it("tokenizer provider defaults to huggingface and is sent", () => {
    expect(payload({ method: "recursive", tokenizer: { name: "intfloat/e5-large-v2" } })).toEqual({
      method: "recursive",
      tokenizer: { provider: "huggingface", name: "intfloat/e5-large-v2" },
    });
  });
});

describe("chunking config - validation (mirrors the API)", () => {
  it("rejects the removed methods", () => {
    for (const method of ["section_greedy", "md_header_level", "block_window"]) {
      expect(ChunkingConfig.safeParse({ method }).success).toBe(false);
    }
  });

  it("rejects the removed options as unknown keys", () => {
    for (const extra of [
      { modelName: "gte" },
      { tMin: 100 },
      { tMax: 500 },
      { chunkAtLevel: 2 },
      { overlapBlocks: 1 },
      { overlapMode: "within_budget" },
    ]) {
      expect(ChunkingConfig.safeParse({ method: "recursive", ...extra }).success).toBe(false);
    }
  });

  it("rejects options of another method", () => {
    expect(ChunkingConfig.safeParse({ method: "recursive", headingLevel: 2 }).success).toBe(false);
    expect(ChunkingConfig.safeParse({ method: "markdown_header", chunkOverlap: 10 }).success).toBe(
      false,
    );
    expect(ChunkingConfig.safeParse({ method: "by_title", chunkOverlap: 10 }).success).toBe(false);
    expect(ChunkingConfig.safeParse({ method: "sentence", minChunkSize: 10 }).success).toBe(false);
  });

  it("chunkSize must be an integer in 16-8192", () => {
    expect(RecursiveConfig.safeParse({ method: "recursive", chunkSize: 16 }).success).toBe(true);
    expect(RecursiveConfig.safeParse({ method: "recursive", chunkSize: 8192 }).success).toBe(true);
    expect(RecursiveConfig.safeParse({ method: "recursive", chunkSize: 15 }).success).toBe(false);
    expect(RecursiveConfig.safeParse({ method: "recursive", chunkSize: 8193 }).success).toBe(false);
    expect(RecursiveConfig.safeParse({ method: "recursive", chunkSize: 100.5 }).success).toBe(false);
  });

  it("chunkOverlap must be >= 0 and below the chunk size", () => {
    expect(FixedSizeConfig.safeParse({ method: "fixed_size", chunkOverlap: -1 }).success).toBe(false);
    expect(
      FixedSizeConfig.safeParse({ method: "fixed_size", chunkSize: 100, chunkOverlap: 100 }).success,
    ).toBe(false);
    expect(
      FixedSizeConfig.safeParse({ method: "fixed_size", chunkSize: 100, chunkOverlap: 99 }).success,
    ).toBe(true);
  });

  it("chunkOverlap is checked against the server default 512 when chunkSize is omitted", () => {
    expect(SentenceConfig.safeParse({ method: "sentence", chunkOverlap: 511 }).success).toBe(true);
    const res = SentenceConfig.safeParse({ method: "sentence", chunkOverlap: 512 });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0].message).toBe("chunkOverlap (512) must be less than chunkSize (512)");
    expect(res.error?.issues[0].path).toEqual(["chunkOverlap"]);
  });

  it("minChunkSize must be >= 0 and below the chunk size", () => {
    expect(ByTitleConfig.safeParse({ method: "by_title", minChunkSize: -1 }).success).toBe(false);
    expect(ByTitleConfig.safeParse({ method: "by_title", minChunkSize: 512 }).success).toBe(false);
    expect(
      ByTitleConfig.safeParse({ method: "by_title", chunkSize: 64, minChunkSize: 64 }).success,
    ).toBe(false);
    expect(
      ByTitleConfig.safeParse({ method: "by_title", chunkSize: 64, minChunkSize: 0 }).success,
    ).toBe(true);
  });

  it("the union applies the same cross-field checks as the per-method schemas", () => {
    expect(
      ChunkingConfig.safeParse({ method: "recursive", chunkSize: 64, chunkOverlap: 64 }).success,
    ).toBe(false);
    expect(
      ChunkingConfig.safeParse({ method: "by_title", chunkSize: 64, minChunkSize: 100 }).success,
    ).toBe(false);
  });

  it("headingLevel must be an integer in 1-6", () => {
    for (const level of [1, 6]) {
      expect(
        MarkdownHeaderConfig.safeParse({ method: "markdown_header", headingLevel: level }).success,
      ).toBe(true);
    }
    for (const level of [0, 7, 2.5]) {
      expect(
        MarkdownHeaderConfig.safeParse({ method: "markdown_header", headingLevel: level }).success,
      ).toBe(false);
    }
  });

  it("tokenizer: tiktoken accepts only the supported encodings", () => {
    expect(TokenizerConfig.safeParse({ provider: "tiktoken", name: "o200k_base" }).success).toBe(true);
    expect(TokenizerConfig.safeParse({ provider: "tiktoken", name: "p50k_base" }).success).toBe(false);
  });

  it("tokenizer: huggingface needs a repository id", () => {
    for (const name of ["BAAI/bge-m3", "bert-base-uncased", "org_1/model.v2-final"]) {
      expect(TokenizerConfig.safeParse({ name }).success).toBe(true);
    }
    for (const name of ["", "/model", "org/model/extra", "org/", "-org/model", "org model"]) {
      expect(TokenizerConfig.safeParse({ name }).success).toBe(false);
    }
  });

  it("tokenizer: name is required, provider must be known, no extra keys", () => {
    expect(TokenizerConfig.safeParse({ provider: "huggingface" }).success).toBe(false);
    expect(TokenizerConfig.safeParse({ provider: "sentencepiece", name: "x/y" }).success).toBe(false);
    expect(TokenizerConfig.safeParse({ name: "x/y", revision: "main" }).success).toBe(false);
  });
});
