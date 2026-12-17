import { describe, expect, it } from "vitest";
import { LIVE, buildClientFromEnv } from "../e2e_helpers.js";

function expectZipUrl(payload: any) {
  expect(payload.success).toBe(true);
  expect(typeof payload.url).toBe("string");
  expect(String(payload.url).startsWith("http")).toBe(true);
}

describe("e2e make-zip", () => {
  it.skipIf(!LIVE)("creates zip urls for job and single document", async () => {
    const { requestUid, documentIds } = LIVE!;
    const client = buildClientFromEnv();

    const jobZip = await client.extraction.makeZip({ jobUid: requestUid, localImages: true });
    expectZipUrl(jobZip);
    console.log(`Job ZIP URL: ${(jobZip as any).url}`);

    const docZip = await client.extraction.makeZip({
      jobUid: requestUid,
      documentUid: documentIds[0],
      contentTypes: ["text"],
    });
    expectZipUrl(docZip);
    console.log(`Document ZIP URL (document_id=${documentIds[0]}): ${(docZip as any).url}`);
  });
});
