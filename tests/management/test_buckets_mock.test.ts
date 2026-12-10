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

const REQ_1 = "6f1c3a52-0d4b-4c39-9e0a-2b8f5d7c1e01";
const REQ_2 = "6f1c3a52-0d4b-4c39-9e0a-2b8f5d7c1e02";
const DOC_1 = "a3e4c1d2-5b6f-4a7e-8c9d-0e1f2a3b4c01";
const DOC_2 = "a3e4c1d2-5b6f-4a7e-8c9d-0e1f2a3b4c02";

function makeClient() {
  return new NeuroLinker({ token: TOKEN, baseUrl: BASE_URL, timeoutS: 5 });
}

describe("management.buckets", () => {
  it("create posts {name} and returns the body", async () => {
    let received: unknown;
    server.use(
      http.post(`${BASE_URL}/v1/management/buckets`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ bucket_uid: "b-123", name: "my-bucket" });
      }),
    );

    const client = makeClient();
    const resp = await client.management.buckets.create({ name: "my-bucket" });
    expect(resp).toEqual({ bucket_uid: "b-123", name: "my-bucket" });
    expect(received).toEqual({ name: "my-bucket" });
  });

  it("create rejects empty name", async () => {
    const client = makeClient();
    await expect(
      client.management.buckets.create({ name: "" }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
  });

  it("addSources converts camelCase → snake_case in body and returns void", async () => {
    let received: unknown;
    server.use(
      http.post(`${BASE_URL}/v1/management/buckets/b-1/sources`, async ({ request }) => {
        received = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const client = makeClient();
    const resp = await client.management.buckets.addSources("b-1", {
      sources: [
        { requestUid: REQ_1, docUids: [DOC_1, DOC_2] },
        { requestUid: REQ_2 },
      ],
    });
    expect(resp).toBeUndefined();
    expect(received).toEqual({
      sources: [
        { request_uid: REQ_1, doc_uids: [DOC_1, DOC_2] },
        { request_uid: REQ_2 },
      ],
    });
  });

  it("addSources rejects empty list", async () => {
    const client = makeClient();
    await expect(
      client.management.buckets.addSources("b-1", { sources: [] }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
  });

  it("addSources rejects sources missing requestUid", async () => {
    const client = makeClient();
    await expect(
      client.management.buckets.addSources("b-1", {
        sources: [{ requestUid: "" } as never],
      }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
  });

  it("list calls GET /v1/management/buckets", async () => {
    server.use(
      http.get(`${BASE_URL}/v1/management/buckets`, () =>
        HttpResponse.json({ buckets: [{ bucket_uid: "b-1" }] }),
      ),
    );

    const client = makeClient();
    const resp = await client.management.buckets.list();
    expect((resp as any).buckets).toHaveLength(1);
  });

  it("get and delete work and rejects empty uid", async () => {
    server.use(
      http.get(`${BASE_URL}/v1/management/buckets/b-9`, () =>
        HttpResponse.json({ bucket_uid: "b-9", name: "x" }),
      ),
      http.delete(`${BASE_URL}/v1/management/buckets/b-9`, () =>
        new HttpResponse(null, { status: 204 }),
      ),
    );

    const client = makeClient();
    const got = await client.management.buckets.get("b-9");
    expect((got as any).bucket_uid).toBe("b-9");

    const deleted = await client.management.buckets.delete("b-9");
    expect(deleted).toBeUndefined();

    await expect(client.management.buckets.get("")).rejects.toBeInstanceOf(
      NeuroLinkerConfigError,
    );
    await expect(client.management.buckets.delete("")).rejects.toBeInstanceOf(
      NeuroLinkerConfigError,
    );
  });

  it("propagates non-2xx as NeuroLinkerAPIError", async () => {
    server.use(
      http.post(`${BASE_URL}/v1/management/buckets`, () =>
        HttpResponse.json({ detail: "bad" }, { status: 400 }),
      ),
    );

    const client = makeClient();
    await expect(
      client.management.buckets.create({ name: "x" }),
    ).rejects.toBeInstanceOf(NeuroLinkerAPIError);
  });

  it("create and rename check the name like the API (1-200 chars, not blank, no control chars)", async () => {
    const client = makeClient();
    for (const name of [" ", "a".repeat(201), "bad\u0007name", "tab\tinside"]) {
      await expect(client.management.buckets.create({ name })).rejects.toBeInstanceOf(
        NeuroLinkerConfigError,
      );
      await expect(client.management.buckets.rename("b-1", { name })).rejects.toBeInstanceOf(
        NeuroLinkerConfigError,
      );
    }
  });

  it("create accepts 200 characters, counted as code points", async () => {
    let received: any;
    server.use(
      http.post(`${BASE_URL}/v1/management/buckets`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ bucket_uid: "b-1", name: received.name });
      }),
    );
    const name = "\u{1F600}".repeat(200); // 400 UTF-16 units, 200 characters
    await makeClient().management.buckets.create({ name });
    expect(received).toEqual({ name });
  });

  it("rename PATCHes {name} and returns the body", async () => {
    let method: string | undefined;
    let received: unknown;
    server.use(
      http.patch(`${BASE_URL}/v1/management/buckets/b-1`, async ({ request }) => {
        method = request.method;
        received = await request.json();
        return HttpResponse.json({ bucket_uid: "b-1", name: "renamed" });
      }),
    );
    const resp = await makeClient().management.buckets.rename("b-1", { name: "renamed" });
    expect(method).toBe("PATCH");
    expect(received).toEqual({ name: "renamed" });
    expect(resp).toEqual({ bucket_uid: "b-1", name: "renamed" });
    await expect(
      makeClient().management.buckets.rename("", { name: "x" }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
  });

  it("removeDocument sends DELETE with a JSON body and returns void", async () => {
    const captured: { method?: string; contentType?: string | null; body?: unknown } = {};
    server.use(
      http.delete(`${BASE_URL}/v1/management/buckets/b-1/sources/document`, async ({ request }) => {
        captured.method = request.method;
        captured.contentType = request.headers.get("content-type");
        captured.body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const resp = await makeClient().management.buckets.removeDocument("b-1", {
      requestUid: REQ_1,
      docUid: DOC_1,
    });
    expect(resp).toBeUndefined();
    expect(captured.method).toBe("DELETE");
    expect(captured.contentType).toBe("application/json");
    expect(captured.body).toEqual({ request_uid: REQ_1, doc_uid: DOC_1 });
  });

  it("removeDocument surfaces 409 (source not ready) as NeuroLinkerAPIError", async () => {
    server.use(
      http.delete(`${BASE_URL}/v1/management/buckets/b-1/sources/document`, () =>
        HttpResponse.json({ detail: "extraction still registering documents" }, { status: 409 }),
      ),
    );
    const err = await makeClient()
      .management.buckets.removeDocument("b-1", { requestUid: REQ_1, docUid: DOC_1 })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NeuroLinkerAPIError);
    expect((err as NeuroLinkerAPIError).statusCode).toBe(409);
  });

  it("removeDocument and addSources require UUIDs (no request sent)", async () => {
    const client = makeClient();
    await expect(
      client.management.buckets.removeDocument("b-1", { requestUid: "req-1", docUid: DOC_1 }),
    ).rejects.toThrow("requestUid must be a valid UUID.");
    await expect(
      client.management.buckets.removeDocument("b-1", { requestUid: REQ_1, docUid: "d-1" }),
    ).rejects.toThrow("docUid must be a valid UUID.");
    await expect(
      client.management.buckets.addSources("b-1", { sources: [{ requestUid: "req-1" }] }),
    ).rejects.toThrow("sources[0].requestUid must be a valid UUID.");
    await expect(
      client.management.buckets.addSources("b-1", {
        sources: [{ requestUid: REQ_1, docUids: [DOC_1, "d-2"] }],
      }),
    ).rejects.toThrow("sources[0].docUids[1] must be a valid UUID.");
  });
});
