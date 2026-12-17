import { describe, expect, it } from "vitest";
import {
  Content,
  EMBEDDING_INPUTS,
  EmbeddingContentType,
  EmbeddingVector,
} from "../../src/index.js";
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

  it.each(["item_", "chunk_", "meta_"])(
    "EmbeddingVector names the reserved prefix %s in the error",
    (prefix) => {
      const res = EmbeddingVector.safeParse({
        vectorType: "dense",
        fieldName: `${prefix}vec`,
        modelName: "ainexxo-bge-m3",
      });
      expect(res.success).toBe(false);
      expect(res.error?.issues[0].message).toBe(
        `fieldName cannot start with '${prefix}' - reserved namespace for internal fields. Got: '${prefix}vec'`,
      );
    },
  );

  // chunk_index is caught first by the chunk_ prefix, as in the API.
  it.each(["id", "content", "header_path", "file_name", "pages", "document_id", "token_count"])(
    "EmbeddingVector rejects the chunk record field name %s",
    (fieldName) => {
      const res = EmbeddingVector.safeParse({
        vectorType: "dense",
        fieldName,
        modelName: "ainexxo-bge-m3",
      });
      expect(res.success).toBe(false);
      expect(res.error?.issues[0].message).toBe(
        `fieldName '${fieldName}' is reserved for chunk record fields and cannot be used as a vector name.`,
      );
    },
  );

  it("EmbeddingVector accepts a name that only contains a chunk field name", () => {
    for (const fieldName of ["content_dense", "text_pages"]) {
      expect(
        EmbeddingVector.safeParse({ vectorType: "dense", fieldName, modelName: "ainexxo-bge-m3" })
          .success,
      ).toBe(true);
    }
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

  it("the item types are text, table, chart and image", () => {
    expect(EmbeddingContentType.options).toEqual(["text", "table", "chart", "image"]);
    expect([...EMBEDDING_INPUTS]).toEqual(["content", "description", "header_path"]);
  });

  it.each(["text", "table", "chart", "image"] as const)(
    "Content %s accepts content, description and header_path",
    (contentType) => {
      const parsed = Content.parse({
        contentType,
        inputs: ["content", "description", "header_path"],
        vectors: [{ vectorType: "dense", fieldName: `${contentType}_dense`, modelName: "ainexxo-bge-m3" }],
      });
      expect(contentToPayload(parsed)).toEqual({
        content_type: contentType,
        inputs: ["content", "description", "header_path"],
        vectors: [
          { vector_type: "dense", field_name: `${contentType}_dense`, model_name: "ainexxo-bge-m3" },
        ],
      });
    },
  );

  it.each([
    ["image", ["image_base64", "description"], "image_base64"],
    ["image", ["extracted_text", "legend"], "extracted_text, legend"],
    ["table", ["data", "content"], "data"],
    ["chart", ["legend"], "legend"],
    ["text", ["text"], "text"],
  ] as const)(
    "Content %s rejects removed or unknown inputs %j, listing the allowed ones",
    (contentType, inputs, invalid) => {
      const res = Content.safeParse({
        contentType,
        inputs,
        vectors: [{ vectorType: "dense", fieldName: "v", modelName: "ainexxo-bge-m3" }],
      });
      expect(res.success).toBe(false);
      expect(res.error?.issues.map((i) => i.message)).toEqual([
        `Invalid inputs for contentType '${contentType}': ${invalid}. Allowed inputs: content, description, header_path`,
      ]);
    },
  );

  it("Content rejects an unknown contentType", () => {
    expect(
      Content.safeParse({
        contentType: "figure",
        inputs: ["content"],
        vectors: [{ vectorType: "dense", fieldName: "v", modelName: "ainexxo-bge-m3" }],
      }).success,
    ).toBe(false);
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
