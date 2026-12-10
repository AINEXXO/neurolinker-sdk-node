import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import { NeuroLinker, NeuroLinkerAPIError, NeuroLinkerConfigError } from "../../src/index.js";

const BASE_URL = "https://mock.neurolinker.test";
const TOKEN = "nl_mock";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function makeClient() {
  return new NeuroLinker({ token: TOKEN, baseUrl: BASE_URL, timeoutS: 5 });
}

describe("management.externalKeys", () => {
  it("list GETs /v1/management/external-keys and returns the body", async () => {
    const body = {
      keys: [
        {
          name: "embedding-text_dense",
          kind: "embedding",
          service: "openai/text-embedding-3-small",
          vector_field: "text_dense",
          created_at: "2026-12-01T10:00:00Z",
          updated_at: "2026-12-02T10:00:00Z",
        },
        { name: "pinecone", kind: "vector_db", service: "pinecone", vector_field: null },
      ],
    };
    let auth: string | null = null;
    server.use(
      http.get(`${BASE_URL}/v1/management/external-keys`, ({ request }) => {
        auth = request.headers.get("authorization");
        return HttpResponse.json(body);
      }),
    );
    expect(await makeClient().management.externalKeys.list()).toEqual(body);
    expect(auth).toBe(`Bearer ${TOKEN}`);
  });

  it("delete sends DELETE /v1/management/external-keys/{name} and returns void", async () => {
    let method: string | undefined;
    server.use(
      http.delete(`${BASE_URL}/v1/management/external-keys/embedding-text_dense`, ({ request }) => {
        method = request.method;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const resp = await makeClient().management.externalKeys.delete("embedding-text_dense");
    expect(resp).toBeUndefined();
    expect(method).toBe("DELETE");
  });

  it("delete rejects names the API would refuse (no request sent)", async () => {
    for (const name of ["", "../buckets", "my key", "a/b", "ключ"]) {
      await expect(makeClient().management.externalKeys.delete(name)).rejects.toBeInstanceOf(
        NeuroLinkerConfigError,
      );
    }
  });

  it("surfaces a 503 as NeuroLinkerAPIError", async () => {
    server.use(
      http.get(`${BASE_URL}/v1/management/external-keys`, () =>
        HttpResponse.json({ detail: "Could not read the saved keys." }, { status: 503 }),
      ),
    );
    const err = await makeClient().management.externalKeys.list().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NeuroLinkerAPIError);
    expect((err as NeuroLinkerAPIError).statusCode).toBe(503);
  });
});
