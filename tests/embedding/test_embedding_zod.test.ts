import { describe, expect, it } from "vitest";
import { Content, EmbeddingVector } from "../../src/index.js";
import { contentToPayload } from "../../src/embedding/models.js";

describe("embedding Zod validation", () => {
  it("EmbeddingVector passes unknown keys (provider params) through to the payload", () => {
    const content = Content.parse({
      contentType: "text",
      inputs: ["content"],
      vectors: [
        {
          vectorType: "dense",
          fieldName: "text_dense_voyage",
          modelName: "voyage/voyage-3.5",
          apiKey: "pa-123",
          batchSize: 32,
          input_type: "document",
          dimensions: 1024,
        },
      ],
    });
    expect(contentToPayload(content).vectors).toEqual([
      {
        vector_type: "dense",
        field_name: "text_dense_voyage",
        model_name: "voyage/voyage-3.5",
        api_key: "pa-123",
        batch_size: 32,
        input_type: "document",
        dimensions: 1024,
      },
    ]);
  });

  it("EmbeddingVector batchSize must be a positive integer", () => {
    const base = { vectorType: "dense", fieldName: "v", modelName: "ainexxo-bge-m3" } as const;
    expect(EmbeddingVector.safeParse({ ...base, batchSize: 1 }).success).toBe(true);
    for (const batchSize of [0, -1, 2.5, true, "8"]) {
      expect(EmbeddingVector.safeParse({ ...base, batchSize }).success).toBe(false);
    }
  });

  it("EmbeddingVector rejects wire names of typed options", () => {
    const base = { vectorType: "dense", fieldName: "v", modelName: "ainexxo-bge-m3" } as const;
    const res = EmbeddingVector.safeParse({ ...base, batch_size: 8 });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0].message).toBe("use 'batchSize' instead of 'batch_size'");
    expect(EmbeddingVector.safeParse({ ...base, api_key: "k" }).success).toBe(false);
  });

  it("EmbeddingVector rejects fieldName starting with meta_", () => {
    expect(
      EmbeddingVector.safeParse({
        vectorType: "dense",
        fieldName: "meta_vec",
        modelName: "ainexxo-bge-m3",
      }).success,
    ).toBe(false);
  });

  it("Content rejects empty inputs", () => {
    const res = Content.safeParse({
      contentType: "text",
      inputs: [],
      vectors: [{ vectorType: "dense", fieldName: "v", modelName: "ainexxo-bge-m3" }],
    });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0].message).toBe("inputs must contain at least one field");
  });

  it("EmbeddingVector rejects fieldName starting with item_/chunk_", () => {
    expect(() =>
      EmbeddingVector.parse({
        vectorType: "dense",
        fieldName: "item_test",
        modelName: "ainexxo-bge-m3",
      }),
    ).toThrow();
    expect(() =>
      EmbeddingVector.parse({
        vectorType: "dense",
        fieldName: "chunk_test",
        modelName: "ainexxo-bge-m3",
      }),
    ).toThrow();
  });

  it("Content accepts valid text/image/table inputs", () => {
    const text = Content.parse({
      contentType: "text",
      inputs: ["content", "header_path"],
      vectors: [
        {
          vectorType: "dense",
          fieldName: "text_dense",
          modelName: "ainexxo-bge-m3",
        },
      ],
    });
    const image = Content.parse({
      contentType: "image",
      inputs: ["image_base64", "description", "legend"],
      vectors: [
        {
          vectorType: "dense",
          fieldName: "image_dense",
          modelName: "jina_ai/jina-embeddings-v4",
          apiKey: "jina-key",
        },
      ],
    });
    const table = Content.parse({
      contentType: "table",
      inputs: ["content", "description", "data"],
      vectors: [
        {
          vectorType: "dense",
          fieldName: "table_dense",
          modelName: "text-embedding-3-small",
          apiKey: "sk-key",
        },
      ],
    });
    expect(text.contentType).toBe("text");
    expect(image.contentType).toBe("image");
    expect(table.contentType).toBe("table");
  });

  it("Content rejects invalid inputs for contentType", () => {
    expect(() =>
      Content.parse({
        contentType: "text",
        inputs: ["image_base64"],
        vectors: [
          {
            vectorType: "dense",
            fieldName: "text_dense",
            modelName: "ainexxo-bge-m3",
          },
        ],
      }),
    ).toThrow(/Invalid input/);
  });

  it("Content rejects empty vectors list", () => {
    expect(() =>
      Content.parse({
        contentType: "text",
        inputs: ["content"],
        vectors: [],
      }),
    ).toThrow();
  });

  it("Content accepts a vector list", () => {
    const content = Content.parse({
      contentType: "text",
      inputs: ["content"],
      vectors: [
        {
          vectorType: "dense",
          fieldName: "text_dense_a",
          modelName: "ainexxo-bge-m3",
        },
        {
          vectorType: "sparse",
          fieldName: "text_sparse_b",
          modelName: "ainexxo-splade",
        },
      ],
    });
    expect(Array.isArray(content.vectors)).toBe(true);
  });

  it("contentToPayload converts camelCase to snake_case", () => {
    const parsed = Content.parse({
      contentType: "text",
      inputs: ["content"],
      vectors: [
        {
          vectorType: "dense",
          fieldName: "text_dense",
          modelName: "voyage/voyage-3.5",
          apiKey: "pa-123",
        },
        {
          vectorType: "sparse",
          fieldName: "text_sparse",
          modelName: "ainexxo-splade",
        },
      ],
    });
    expect(contentToPayload(parsed)).toEqual({
      content_type: "text",
      inputs: ["content"],
      vectors: [
        {
          vector_type: "dense",
          field_name: "text_dense",
          model_name: "voyage/voyage-3.5",
          api_key: "pa-123",
        },
        {
          vector_type: "sparse",
          field_name: "text_sparse",
          model_name: "ainexxo-splade",
        },
      ],
    });
  });
});
