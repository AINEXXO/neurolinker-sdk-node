import { describe, expect, it } from "vitest";
import { ContentType, NeuroLinker, extractDocumentIds } from "../../src/index.js";
import { LIVE, TOKEN } from "../e2e_helpers.js";

describe("e2e with explicit client parameters", () => {
  it.skipIf(!LIVE)("overrides timeout/polling and uses optional params", async () => {
    const client = new NeuroLinker({
      token: TOKEN!,
      timeoutS: 900.0,
      pollIntervalS: 1.0,
      pollMaxIntervalS: 6.0,
    });

    // Per-call polling overrides.
    const statusResp = await client.extraction.waitForRequest(LIVE!.requestUid, {
      timeoutS: 600.0,
      pollIntervalS: 1.5,
      pollMaxIntervalS: 8.0,
    });
    const documentIds = extractDocumentIds(statusResp);
    expect(documentIds.length).toBeGreaterThan(0);

    const markdown = await client.extraction.documents.markdown(documentIds, {
      contentTypes: [ContentType.TEXT],
    });
    expect((markdown as any).success).toBe(true);
    expect(Array.isArray((markdown as any).results)).toBe(true);
  });
});
