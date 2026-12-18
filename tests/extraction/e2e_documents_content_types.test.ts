import { describe, it } from "vitest";
import { ContentType } from "../../src/index.js";
import { LIVE, assertDocumentsResultsSchema, buildClientFromEnv } from "../e2e_helpers.js";

describe("e2e documents content_types", () => {
  it.skipIf(!LIVE)("accepts content_types filter for markdown/json", async () => {
    const docIds = LIVE!.documentIds;
    const client = buildClientFromEnv();

    for (const ct of [
      ContentType.TEXT,
      ContentType.FORMULA,
      ContentType.TABLES,
      ContentType.IMAGES,
    ]) {
      const md = await client.extraction.documents.markdown(docIds, { contentTypes: [ct] });
      assertDocumentsResultsSchema(md);
      const js = await client.extraction.documents.json(docIds, { contentTypes: [ct] });
      assertDocumentsResultsSchema(js);
    }
  });
});
