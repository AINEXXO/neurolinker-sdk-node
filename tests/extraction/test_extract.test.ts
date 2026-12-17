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

function makeClient(): NeuroLinker {
  return new NeuroLinker({ token: TOKEN, baseUrl: BASE_URL, timeoutS: 5 });
}

describe("extraction.extract — mocks", () => {
  it("URLs mode: includes alias, description and enrichment_mode in multipart form", async () => {
    const captured: { url?: string; body?: string } = {};
    server.use(
      http.post(`${BASE_URL}/v1/extract`, async ({ request }) => {
        captured.url = request.url;
        captured.body = await request.text();
        return HttpResponse.json({ request_uid: "req-1", status: "submitted" });
      }),
    );

    const client = makeClient();
    const resp = await client.extraction.extract({
      urls: ["https://example.com/report.pdf"],
      alias: "test-alias",
      description: "test desc",
      enrichmentMode: "base",
    });

    const body = decodeURIComponent(captured.body!);
    expect(captured.url).toBe(`${BASE_URL}/v1/extract`);
    expect(body).toContain("documents_url");
    expect(body).toContain("https://example.com/report.pdf");
    expect(body).toContain("test-alias");
    expect(body).toContain("test desc");
    expect(body).toContain('"enrichment_mode":"base"');
    expect((resp as any).request_uid).toBe("req-1");
  });

  it("documents mode: keeps multipart upload and can send enrichment_mode without documents_url", async () => {
    let body = "";
    server.use(
      http.post(`${BASE_URL}/v1/extract`, async ({ request }) => {
        body = await request.text();
        return HttpResponse.json({ request_uid: "req-2", status: "submitted" });
      }),
    );

    const client = makeClient();
    const resp = await client.extraction.extract({
      documents: [{ filename: "report.pdf", content: Buffer.from("%PDF-fake-bytes%") }],
      alias: "batch-2026",
      enrichmentMode: "base",
    });

    expect(body).toContain("report.pdf");
    expect(body).toContain("batch-2026");
    expect(body).toContain("enrichment_mode");
    expect(body).toContain("base");
    expect(body).not.toContain("documents_url");
    expect((resp as any).request_uid).toBe("req-2");
  });

  it.each([true, false])("sends table_reread=%s in the form JSON", async (tableReread) => {
    let form: Record<string, unknown> | undefined;
    server.use(
      http.post(`${BASE_URL}/v1/extract`, async ({ request }) => {
        const fd = await request.formData();
        form = JSON.parse(String(fd.get("form")));
        return HttpResponse.json({ request_uid: "req-t", status: "PENDING" });
      }),
    );
    await makeClient().extraction.extract({
      urls: ["https://example.com/report.pdf"],
      tableReread,
    });
    expect(form).toEqual({
      documents_url: ["https://example.com/report.pdf"],
      table_reread: tableReread,
    });
  });

  it("omits table_reread when not given (server default true)", async () => {
    let form: Record<string, unknown> | undefined;
    server.use(
      http.post(`${BASE_URL}/v1/extract`, async ({ request }) => {
        const fd = await request.formData();
        form = JSON.parse(String(fd.get("form")));
        return HttpResponse.json({ request_uid: "req-t", status: "PENDING" });
      }),
    );
    await makeClient().extraction.extract({ urls: ["https://example.com/report.pdf"] });
    expect(form).not.toHaveProperty("table_reread");
  });

  it("rejects a non-boolean tableReread", async () => {
    await expect(
      makeClient().extraction.extract({
        urls: ["https://example.com/report.pdf"],
        tableReread: "no" as never,
      }),
    ).rejects.toThrow("tableReread must be a boolean");
  });

  it("rejects the removed enrichmentMode turbo, listing the allowed modes", async () => {
    await expect(
      makeClient().extraction.extract({
        urls: ["https://example.com/report.pdf"],
        enrichmentMode: "turbo" as never,
      }),
    ).rejects.toThrow('enrichmentMode must be one of ["base"], got "turbo".');
  });

  it.each(["off", "standard", "max"] as const)(
    "sends table_reread_mode=%s in the form JSON",
    async (tableRereadMode) => {
      let form: Record<string, unknown> | undefined;
      server.use(
        http.post(`${BASE_URL}/v1/extract`, async ({ request }) => {
          const fd = await request.formData();
          form = JSON.parse(String(fd.get("form")));
          return HttpResponse.json({ request_uid: "req-m", status: "PENDING" });
        }),
      );
      await makeClient().extraction.extract({
        urls: ["https://example.com/report.pdf"],
        tableRereadMode,
      });
      expect(form).toEqual({
        documents_url: ["https://example.com/report.pdf"],
        table_reread_mode: tableRereadMode,
      });
    },
  );

  it("omits table_reread_mode when not given (tableReread decides)", async () => {
    let form: Record<string, unknown> | undefined;
    server.use(
      http.post(`${BASE_URL}/v1/extract`, async ({ request }) => {
        const fd = await request.formData();
        form = JSON.parse(String(fd.get("form")));
        return HttpResponse.json({ request_uid: "req-m", status: "PENDING" });
      }),
    );
    await makeClient().extraction.extract({
      urls: ["https://example.com/report.pdf"],
      tableReread: true,
    });
    expect(form).toEqual({
      documents_url: ["https://example.com/report.pdf"],
      table_reread: true,
    });
  });

  it("rejects an unknown tableRereadMode, listing the allowed values", async () => {
    const call = makeClient().extraction.extract({
      urls: ["https://example.com/report.pdf"],
      tableRereadMode: "ultra" as never,
    });
    await expect(call).rejects.toBeInstanceOf(NeuroLinkerConfigError);
    await expect(call).rejects.toThrow(
      'tableRereadMode must be one of ["off","standard","max"], got "ultra".',
    );
  });

  it.each(["standard", "max"] as const)(
    "rejects tableReread false with tableRereadMode %s before sending",
    async (tableRereadMode) => {
      await expect(
        makeClient().extraction.extract({
          urls: ["https://example.com/report.pdf"],
          tableReread: false,
          tableRereadMode,
        }),
      ).rejects.toThrow("tableReread false cannot be combined with tableRereadMode");
    },
  );

  it("accepts tableReread false with tableRereadMode off and sends both", async () => {
    let form: Record<string, unknown> | undefined;
    server.use(
      http.post(`${BASE_URL}/v1/extract`, async ({ request }) => {
        const fd = await request.formData();
        form = JSON.parse(String(fd.get("form")));
        return HttpResponse.json({ request_uid: "req-m", status: "PENDING" });
      }),
    );
    await makeClient().extraction.extract({
      urls: ["https://example.com/report.pdf"],
      tableReread: false,
      tableRereadMode: "off",
    });
    expect(form).toEqual({
      documents_url: ["https://example.com/report.pdf"],
      table_reread: false,
      table_reread_mode: "off",
    });
  });

  it("rejects invalid enrichmentMode", async () => {
    const client = makeClient();
    await expect(
      client.extraction.extract({
        urls: ["https://example.com/report.pdf"],
        enrichmentMode: "fast" as never,
      }),
    ).rejects.toBeInstanceOf(NeuroLinkerConfigError);
  });

  it("propagates non-2xx as NeuroLinkerAPIError", async () => {
    server.use(
      http.post(`${BASE_URL}/v1/extract`, () =>
        HttpResponse.json({ detail: "bad" }, { status: 400 }),
      ),
    );

    const client = makeClient();
    await expect(
      client.extraction.extract({ urls: ["https://example.com/report.pdf"] }),
    ).rejects.toBeInstanceOf(NeuroLinkerAPIError);
  });
});
