import { describe, expect, it } from "vitest";
import { extractDocumentIds } from "../../src/index.js";
import { LIVE, buildClientFromEnv } from "../e2e_helpers.js";

// tests/live_setup.ts submits the shared extraction through the same helpers;
// this test runs the wait-and-read half of the minimal flow on it.
describe("e2e minimal sdk usage", () => {
  it.skipIf(!LIVE)("runs a minimal end-to-end flow", async () => {
    const client = buildClientFromEnv();

    const statusResp = await client.extraction.waitForRequest(LIVE!.requestUid);
    const documentIds = extractDocumentIds(statusResp);
    expect([...documentIds].sort()).toEqual([...LIVE!.documentIds].sort());

    const docsJson = await client.extraction.documents.json(documentIds);
    expect((docsJson as any).success).toBe(true);
    expect(Array.isArray((docsJson as any).results)).toBe(true);
  });
});
