import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import { NeuroLinker } from "../../src/index.js";

const BASE_URL = "https://mock.neurolinker.test";
const TOKEN = "nl_mock";
const REQUEST_UID = "5f0c2f0e-8a52-4a0e-9d55-3c2f3f6c1a10";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function makeClient(): NeuroLinker {
  return new NeuroLinker({
    token: TOKEN,
    baseUrl: BASE_URL,
    timeoutS: 5,
    pollIntervalS: 0.01,
    pollMaxIntervalS: 0.02,
  });
}

/** Serve the given overall statuses in order, repeating the last one. */
function serveStatuses(statuses: Array<string | 404>): { calls: () => number } {
  let calls = 0;
  server.use(
    http.get(`${BASE_URL}/v1/request-status/${REQUEST_UID}`, () => {
      const next = statuses[Math.min(calls, statuses.length - 1)];
      calls += 1;
      if (next === 404) {
        return HttpResponse.json({ detail: "not found" }, { status: 404 });
      }
      return HttpResponse.json({
        success: true,
        request_id: REQUEST_UID,
        status: next,
        documents: [],
        job_page_url: "https://app.example/jobs/x",
      });
    }),
  );
  return { calls: () => calls };
}

describe("extraction.waitForRequest", () => {
  it("stops on 'partial' (some documents completed, others failed)", async () => {
    const counter = serveStatuses(["processing", "processing", "partial"]);
    const out = await makeClient().extraction.waitForRequest(REQUEST_UID);
    expect(out.status).toBe("partial");
    expect(counter.calls()).toBe(3);
  });

  it.each(["completed", "failed"])("stops on '%s'", async (status) => {
    const counter = serveStatuses(["processing", status]);
    const out = await makeClient().extraction.waitForRequest(REQUEST_UID);
    expect(out.status).toBe(status);
    expect(counter.calls()).toBe(2);
  });

  it("keeps polling through a 404 until the documents are registered", async () => {
    const counter = serveStatuses([404, "processing", "completed"]);
    const out = await makeClient().extraction.waitForRequest(REQUEST_UID);
    expect(out.status).toBe("completed");
    expect(counter.calls()).toBe(3);
  });

  it("does not treat 'pending' as terminal and times out with the job URL", async () => {
    serveStatuses(["pending"]);
    await expect(
      makeClient().extraction.waitForRequest(REQUEST_UID, { timeoutS: 0.1 }),
    ).rejects.toThrow(/Timeout waiting for request .*Job URL: https:\/\/app\.example\/jobs\/x/);
  });
});
