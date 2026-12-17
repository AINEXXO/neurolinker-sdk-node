import { describe, expect, it } from "vitest";
import { LIVE, assertDocumentsResultsSchema, buildClientFromEnv } from "../e2e_helpers.js";

describe("e2e all public endpoints (url mode)", () => {
  it.skipIf(!LIVE)("covers tasks/status/documents endpoints", async () => {
    const { requestUid, documentIds: docIds } = LIVE!;
    const client = buildClientFromEnv();

    const tasks = await client.extraction.listTasks();
    expect(typeof tasks).toBe("object");
    expect((tasks as any).success).toBeDefined();

    const status = await client.extraction.status.request(requestUid);
    expect((status as any).status).toBe("completed");

    const docStatus = await client.extraction.status.document(docIds[0]);
    expect(typeof docStatus).toBe("object");
    expect((docStatus as any).success).toBeDefined();

    assertDocumentsResultsSchema(await client.extraction.documents.json(docIds));
    assertDocumentsResultsSchema(await client.extraction.documents.markdown(docIds));
    assertDocumentsResultsSchema(
      await client.extraction.documents.documentSummary(docIds, { summaryType: "page" }),
    );
    assertDocumentsResultsSchema(await client.extraction.documents.pageSummaries(docIds));
    assertDocumentsResultsSchema(await client.extraction.documents.images(docIds));
  });
});
