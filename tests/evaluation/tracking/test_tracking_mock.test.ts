import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import { NeuroLinker, NeuroLinkerConfigError } from "../../../src/index.js";

const BASE_URL = "https://mock.neurolinker.test";
const TOKEN = "nl_mock";
const TRACK_UID = "c6883578-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const TRACE_ID = "0af7651916cd43dd8448eb211c80319c";
const SPAN_ID = "b7ad6b7169203331";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function makeClient() {
  return new NeuroLinker({ token: TOKEN, baseUrl: BASE_URL, timeoutS: 5 });
}

describe("evaluation.tracking", () => {
  it("tracks.create posts {name} and returns the body", async () => {
    let received: unknown;
    server.use(
      http.post(`${BASE_URL}/v1/eval/tracks`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ track_uid: TRACK_UID, name: "prod-rag", active: true });
      }),
    );

    const client = makeClient();
    const resp = await client.evaluation.tracking.tracks.create({ name: "prod-rag" });
    expect(received).toEqual({ name: "prod-rag" });
    expect((resp as Record<string, unknown>).track_uid).toBe(TRACK_UID);
  });

  it("tracks.list calls GET /v1/eval/tracks", async () => {
    let method: string | null = null;
    server.use(
      http.get(`${BASE_URL}/v1/eval/tracks`, ({ request }) => {
        method = request.method;
        return HttpResponse.json({ tracks: [{ track_uid: TRACK_UID, active: true }] });
      }),
    );

    const client = makeClient();
    const resp = await client.evaluation.tracking.tracks.list();
    expect(method).toBe("GET");
    expect(((resp as Record<string, unknown>).tracks as unknown[]).length).toBe(1);
  });

  it("tracks.setActive PATCHes {active}", async () => {
    let method: string | null = null;
    let received: unknown;
    server.use(
      http.patch(`${BASE_URL}/v1/eval/tracks/${TRACK_UID}`, async ({ request }) => {
        method = request.method;
        received = await request.json();
        return HttpResponse.json({ track_uid: TRACK_UID, active: false });
      }),
    );

    const client = makeClient();
    const resp = await client.evaluation.tracking.tracks.setActive(TRACK_UID, { active: false });
    expect(method).toBe("PATCH");
    expect(received).toEqual({ active: false });
    expect((resp as Record<string, unknown>).active).toBe(false);
  });

  it("queries lists per-query rows with the limit query param", async () => {
    let limit: string | null = null;
    server.use(
      http.get(`${BASE_URL}/v1/eval/tracks/${TRACK_UID}/queries`, ({ request }) => {
        limit = new URL(request.url).searchParams.get("limit");
        return HttpResponse.json({
          track_uid: TRACK_UID,
          queries: [{ trace_id: TRACE_ID, user_input: "Q", metrics: { faithfulness: 0.9 } }],
        });
      }),
    );

    const client = makeClient();
    const resp = await client.evaluation.tracking.queries(TRACK_UID, { limit: 50 });
    expect(limit).toBe("50");
    expect(((resp as Record<string, unknown>).queries as unknown[]).length).toBe(1);
  });

  it("query drills down into a single trace", async () => {
    let url: string | null = null;
    server.use(
      http.get(`${BASE_URL}/v1/eval/tracks/${TRACK_UID}/queries/${TRACE_ID}`, ({ request }) => {
        url = request.url;
        return HttpResponse.json({
          track_uid: TRACK_UID,
          trace_id: TRACE_ID,
          retrieved_contexts: ["ctx"],
          metrics: {},
        });
      }),
    );

    const client = makeClient();
    const resp = await client.evaluation.tracking.query(TRACK_UID, TRACE_ID);
    expect(url).toContain(`/v1/eval/tracks/${TRACK_UID}/queries/${TRACE_ID}`);
    expect((resp as Record<string, unknown>).retrieved_contexts).toEqual(["ctx"]);
  });

  it("validates user-supplied input", async () => {
    const client = makeClient();
    await expect(
      client.evaluation.tracking.tracks.create({ name: "" }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
    await expect(
      client.evaluation.tracking.tracks.setActive("", { active: true }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
    await expect(client.evaluation.tracking.queries("")).rejects.toBeInstanceOf(
      NeuroLinkerConfigError,
    );
    await expect(client.evaluation.tracking.query(TRACK_UID, "")).rejects.toBeInstanceOf(
      NeuroLinkerConfigError,
    );
  });

  it("tracks.create sends scope when given", async () => {
    let received: unknown;
    server.use(
      http.post(`${BASE_URL}/v1/eval/tracks`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ track_uid: TRACK_UID, scope: "retrievals_only" });
      }),
    );
    await makeClient().evaluation.tracking.tracks.create({
      name: "agent",
      scope: "retrievals_only",
    });
    expect(received).toEqual({ name: "agent", scope: "retrievals_only" });
  });

  it.each([
    [{ scope: "retrievals_only" }, { scope: "retrievals_only" }],
    [{ active: true, scope: "queries_and_retrievals" }, { active: true, scope: "queries_and_retrievals" }],
    [{ active: false }, { active: false }],
  ] as const)("tracks.update(%j) PATCHes %j in one call", async (args, wire) => {
    let calls = 0;
    let received: unknown;
    server.use(
      http.patch(`${BASE_URL}/v1/eval/tracks/${TRACK_UID}`, async ({ request }) => {
        calls += 1;
        received = await request.json();
        return HttpResponse.json({ track_uid: TRACK_UID, ...wire });
      }),
    );
    await makeClient().evaluation.tracking.tracks.update(TRACK_UID, args);
    expect(calls).toBe(1);
    expect(received).toEqual(wire);
  });

  it("tracks.setScope PATCHes {scope}", async () => {
    let received: unknown;
    server.use(
      http.patch(`${BASE_URL}/v1/eval/tracks/${TRACK_UID}`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ track_uid: TRACK_UID, scope: "retrievals_only" });
      }),
    );
    const resp = await makeClient().evaluation.tracking.tracks.setScope(TRACK_UID, {
      scope: "retrievals_only",
    });
    expect(received).toEqual({ scope: "retrievals_only" });
    expect((resp as Record<string, unknown>).scope).toBe("retrievals_only");
  });

  it("rejects an empty update, an unknown scope and an over-long name (no request sent)", async () => {
    const tracks = makeClient().evaluation.tracking.tracks;
    await expect(tracks.update(TRACK_UID, {})).rejects.toThrow("give at least one of: active, scope.");
    await expect(
      tracks.update(TRACK_UID, { scope: "everything" as never }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
    await expect(
      tracks.create({ name: "x", scope: "queries" as never }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
    await expect(tracks.create({ name: "n".repeat(201) })).rejects.toThrow(
      "name must be at most 200 characters.",
    );
  });

  it("retrievals lists per-search rows with the limit query param", async () => {
    let limit: string | null = null;
    server.use(
      http.get(`${BASE_URL}/v1/eval/tracks/${TRACK_UID}/retrievals`, ({ request }) => {
        limit = new URL(request.url).searchParams.get("limit");
        return HttpResponse.json({
          track_uid: TRACK_UID,
          retrievals: [{ span_id: SPAN_ID, trace_id: TRACE_ID, search_type: "vector", metrics: {} }],
        });
      }),
    );
    const client = makeClient();
    const resp = await client.evaluation.tracking.retrievals(TRACK_UID, { limit: 25 });
    expect(limit).toBe("25");
    expect(((resp as Record<string, unknown>).retrievals as unknown[]).length).toBe(1);

    await client.evaluation.tracking.retrievals(TRACK_UID);
    expect(limit).toBe("100");
  });

  it("retrieval drills down into a single search", async () => {
    server.use(
      http.get(`${BASE_URL}/v1/eval/tracks/${TRACK_UID}/retrievals/${SPAN_ID}`, () =>
        HttpResponse.json({
          track_uid: TRACK_UID,
          span_id: SPAN_ID,
          trace_id: TRACE_ID,
          documents: [{ position: 0, id: "d1", score: 0.8, content: "c", relevance: 1 }],
        }),
      ),
    );
    const resp = await makeClient().evaluation.tracking.retrieval(TRACK_UID, SPAN_ID);
    expect((resp as any).documents[0].relevance).toBe(1);
  });

  it("validates retrieval reads and limits (no request sent)", async () => {
    const tracking = makeClient().evaluation.tracking;
    await expect(tracking.retrievals("")).rejects.toBeInstanceOf(NeuroLinkerConfigError);
    await expect(tracking.retrieval(TRACK_UID, "")).rejects.toBeInstanceOf(NeuroLinkerConfigError);
    for (const limit of [0, 501, 2.5]) {
      await expect(tracking.retrievals(TRACK_UID, { limit })).rejects.toThrow(
        "limit must be an integer between 1 and 500",
      );
      await expect(tracking.queries(TRACK_UID, { limit })).rejects.toThrow(
        "limit must be an integer between 1 and 500",
      );
    }
  });
});
