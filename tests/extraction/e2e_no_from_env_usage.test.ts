import { describe, expect, it } from "vitest";
import { NeuroLinker, extractDocumentIds } from "../../src/index.js";
import { LIVE, TOKEN } from "../e2e_helpers.js";

describe("e2e without fromEnv", () => {
  it.skipIf(!LIVE)("works with token only and default base_url", async () => {
    const client = new NeuroLinker({ token: TOKEN! });

    const statusResp = await client.extraction.waitForRequest(LIVE!.requestUid);
    const documentIds = extractDocumentIds(statusResp);
    expect(documentIds.length).toBeGreaterThan(0);

    const result = await client.extraction.documents.documentSummary(documentIds, {
      summaryType: "page",
    });
    expect((result as any).success).toBe(true);
    expect(Array.isArray((result as any).results)).toBe(true);
  });
});
