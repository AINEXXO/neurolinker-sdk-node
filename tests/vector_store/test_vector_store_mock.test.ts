import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import {
  NeuroLinker,
  NeuroLinkerAPIError,
  NeuroLinkerConfigError,
} from "../../src/index.js";

const BASE_URL = "https://mock.neurolinker.test";
const TOKEN = "nl_mock";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function makeClient() {
  return new NeuroLinker({
    token: TOKEN,
    baseUrl: BASE_URL,
    timeoutS: 5,
    pollIntervalS: 0.05,
    pollMaxIntervalS: 0.1,
  });
}

const validCollection = {
  name: "my_collection",
  fields: [
    { name: "chunk_id", dtype: "text" as const, isPrimary: true },
    { name: "content", dtype: "text" as const },
    { name: "text_dense", dtype: "dense_vector" as const, dim: 1024 },
  ],
};

const validVdb = {
  uri: "https://your-cluster.zilliz.com",
  apiKey: "sk-1",
};

describe("vectorStore.collections.create", () => {
  it("posts collection + vector_db_config in snake_case", async () => {
    let received: unknown;
    server.use(
      http.post(`${BASE_URL}/v1/vector-store/collections`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ success: true, already_existed: false });
      }),
    );

    const client = makeClient();
    const resp = await client.vectorStore.collections.create({
      collection: validCollection,
      vectorDbConfig: validVdb,
      database: "main",
    });

    expect((resp as any).success).toBe(true);
    expect(received).toEqual({
      collection: {
        name: "my_collection",
        description: "",
        options: {},
        fields: [
          {
            name: "chunk_id",
            dtype: "text",
            is_primary: true,
            options: {},
          },
          {
            name: "content",
            dtype: "text",
            is_primary: false,
            options: {},
          },
          {
            name: "text_dense",
            dtype: "dense_vector",
            distance: "cosine",
            is_primary: false,
            options: {},
            dim: 1024,
          },
        ],
      },
      vector_db_config: {
        endpoint: "https://your-cluster.zilliz.com",
        timeout: 300,
        api_key: "sk-1",
        namespace: "main",
      },
    });
  });

  it("sends provider and namespace from vectorDbConfig", async () => {
    let received: any;
    server.use(
      http.post(`${BASE_URL}/v1/vector-store/collections`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ success: true });
      }),
    );
    await makeClient().vectorStore.collections.create({
      collection: validCollection,
      vectorDbConfig: { ...validVdb, provider: "milvus", namespace: "docs" },
    });
    expect(received.vector_db_config).toEqual({
      endpoint: validVdb.uri,
      provider: "milvus",
      timeout: 300,
      api_key: "sk-1",
      namespace: "docs",
    });
    expect(received).not.toHaveProperty("database");
  });

  it("rejects database and vectorDbConfig.namespace with different values", async () => {
    await expect(
      makeClient().vectorStore.collections.create({
        collection: validCollection,
        vectorDbConfig: { ...validVdb, namespace: "docs" },
        database: "main",
      }),
    ).rejects.toThrow(
      "Give the database once: vectorDbConfig.namespace is 'docs' but database is 'main'.",
    );
  });

  it("rejects invalid collection (dense_vector without dim)", async () => {
    const client = makeClient();
    await expect(
      client.vectorStore.collections.create({
        collection: {
          name: "bad",
          fields: [{ name: "v", dtype: "dense_vector" }],
        },
        vectorDbConfig: validVdb,
      }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
  });

  it("propagates non-2xx as NeuroLinkerAPIError", async () => {
    server.use(
      http.post(`${BASE_URL}/v1/vector-store/collections`, () =>
        HttpResponse.json({ detail: "bad" }, { status: 400 }),
      ),
    );

    const client = makeClient();
    await expect(
      client.vectorStore.collections.create({
        collection: validCollection,
        vectorDbConfig: validVdb,
      }),
    ).rejects.toBeInstanceOf(NeuroLinkerAPIError);
  });
});

describe("vectorStore.jobs", () => {
  const validMappings = [
    { name: "chunk_id", source: "item_id" },
    { name: "content", source: "chunk_content" },
    { name: "text_dense", source: "text_dense" },
  ];

  it("create posts the v2 settings payload", async () => {
    let received: unknown;
    server.use(
      http.post(`${BASE_URL}/v1/vector-store/jobs`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ job_uid: "vload-1", status: "queued" });
      }),
    );

    const client = makeClient();
    const resp = await client.vectorStore.jobs.create({
      bucketUid: "b-1",
      collectionName: "my_collection",
      fieldMappings: validMappings,
      vectorDbConfig: validVdb,
    });
    expect(resp).toEqual({ job_uid: "vload-1", status: "queued" });
    expect(received).toEqual({
      bucket_uid: "b-1",
      settings: {
        collection_name: "my_collection",
        vector_db_config: {
          endpoint: validVdb.uri,
          timeout: 300,
          api_key: validVdb.apiKey,
        },
        field_mappings: [
          { destination_field: "chunk_id", source_field: "item_id" },
          { destination_field: "content", source_field: "chunk_content" },
          { destination_field: "text_dense", source_field: "text_dense" },
        ],
      },
    });
  });

  it("create sends database as vector_db_config.namespace", async () => {
    let received: any;
    server.use(
      http.post(`${BASE_URL}/v1/vector-store/jobs`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ job_uid: "vload-n", status: "pending" });
      }),
    );
    await makeClient().vectorStore.jobs.create({
      bucketUid: "b-1",
      collectionName: "my_collection",
      fieldMappings: validMappings,
      vectorDbConfig: validVdb,
      database: "main",
    });
    expect(received.settings.vector_db_config.namespace).toBe("main");
    expect(received).not.toHaveProperty("database");
  });

  it("create accepts dotted v2 sources and vector dtypes", async () => {
    let received: any;
    server.use(
      http.post(`${BASE_URL}/v1/vector-store/jobs`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ job_uid: "vload-d", status: "pending" });
      }),
    );
    await makeClient().vectorStore.jobs.create({
      bucketUid: "b-1",
      collectionName: "my_collection",
      fieldMappings: [
        { name: "id", source: "embedding_items.id" },
        { name: "text", source: "content" },
        { name: "section", source: "header_path", dtype: "text" },
        { name: "brand", source: "metadata.brand" },
        { name: "text_dense", source: "embedding_items.vectors.text_dense", dtype: "dense_vector" },
      ],
      vectorDbConfig: validVdb,
    });
    expect(received.settings.field_mappings).toEqual([
      { destination_field: "id", source_field: "embedding_items.id" },
      { destination_field: "text", source_field: "content" },
      { destination_field: "section", source_field: "header_path", dtype: "text" },
      { destination_field: "brand", source_field: "metadata.brand" },
      {
        destination_field: "text_dense",
        source_field: "embedding_items.vectors.text_dense",
        dtype: "dense_vector",
      },
    ]);
  });

  it.each([
    ["item_content", "'item_content' was removed: map 'chunk_content', the text an LLM reads."],
    ["item_token_count", "'item_token_count' was removed: map 'chunk_token_count'."],
    [
      "embedding_items.content",
      "'embedding_items.content' was removed: map 'content', the text an LLM reads.",
    ],
    ["embedding_items.token_count", "'embedding_items.token_count' was removed: map 'token_count'."],
  ])("create rejects the removed source %s before sending", async (source, message) => {
    await expect(
      makeClient().vectorStore.jobs.create({
        bucketUid: "b-1",
        collectionName: "my_collection",
        fieldMappings: [{ name: "x", source }],
        vectorDbConfig: validVdb,
      }),
    ).rejects.toThrow(message);
  });

  it("create rejects empty bucketUid / collectionName", async () => {
    const client = makeClient();
    await expect(
      client.vectorStore.jobs.create({
        bucketUid: "",
        collectionName: "x",
        fieldMappings: validMappings,
        vectorDbConfig: validVdb,
      }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);

    await expect(
      client.vectorStore.jobs.create({
        bucketUid: "b",
        collectionName: "",
        fieldMappings: validMappings,
        vectorDbConfig: validVdb,
      }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
  });

  it("create sends a mapping dtype and nullable metadata fields", async () => {
    let collectionBody: any;
    let loadBody: any;
    server.use(
      http.post(`${BASE_URL}/v1/vector-store/collections`, async ({ request }) => {
        collectionBody = await request.json();
        return HttpResponse.json({ success: true });
      }),
      http.post(`${BASE_URL}/v1/vector-store/jobs`, async ({ request }) => {
        loadBody = await request.json();
        return HttpResponse.json({ job_uid: "vload-2", status: "pending" });
      }),
    );

    const client = makeClient();
    await client.vectorStore.collections.create({
      collection: {
        name: "with_meta",
        fields: [
          { name: "chunk_id", dtype: "text", isPrimary: true },
          { name: "issue_date", dtype: "date", nullable: true },
          { name: "tags", dtype: "array", nullable: true },
          { name: "text_dense", dtype: "dense_vector", dim: 4 },
        ],
      },
      vectorDbConfig: validVdb,
    });
    expect(collectionBody.collection.fields[1]).toEqual({
      name: "issue_date",
      dtype: "date",
      is_primary: false,
      nullable: true,
      options: {},
    });
    expect(collectionBody.collection.fields[2].nullable).toBe(true);
    expect(collectionBody.collection.fields[0]).not.toHaveProperty("nullable");

    await client.vectorStore.jobs.create({
      bucketUid: "b-1",
      collectionName: "with_meta",
      fieldMappings: [
        { name: "chunk_id", source: "item_id" },
        { name: "issue_date", source: "meta_issue_date", dtype: "date" },
        { name: "tags", source: "meta_tags", dtype: "array" },
      ],
      vectorDbConfig: validVdb,
    });
    expect(loadBody.settings.field_mappings).toEqual([
      { destination_field: "chunk_id", source_field: "item_id" },
      { destination_field: "issue_date", source_field: "meta_issue_date", dtype: "date" },
      { destination_field: "tags", source_field: "meta_tags", dtype: "array" },
    ]);
  });

  it("create rejects empty fieldMappings", async () => {
    const client = makeClient();
    await expect(
      client.vectorStore.jobs.create({
        bucketUid: "b-1",
        collectionName: "c",
        fieldMappings: [],
        vectorDbConfig: validVdb,
      }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
  });

  it("get + wait flow", async () => {
    let attempts = 0;
    server.use(
      http.get(`${BASE_URL}/v1/vector-store/jobs/b-1/vload-2`, () => {
        attempts += 1;
        if (attempts < 2) {
          return HttpResponse.json({ job_uid: "vload-2", status: "running" });
        }
        return HttpResponse.json({ job_uid: "vload-2", status: "completed" });
      }),
    );

    const client = makeClient();
    const got = await client.vectorStore.jobs.get("b-1", "vload-2");
    expect((got as any).status).toBe("running");

    const final = await client.vectorStore.jobs.wait("b-1", "vload-2");
    expect((final as any).status).toBe("completed");
  });
});
