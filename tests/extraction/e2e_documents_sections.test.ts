import { describe, it } from "vitest";
import { LIVE, assertDocumentsResultsSchema, buildClientFromEnv } from "../e2e_helpers.js";

describe("e2e documents summary endpoints", () => {
  it.skipIf(!LIVE)(
    "validates page/section summaries and document_summary requires summary_type",
    async () => {
      const docIds = LIVE!.documentIds;
      const documents = buildClientFromEnv().extraction.documents;

      assertDocumentsResultsSchema(await documents.pageSummaries(docIds));
      assertDocumentsResultsSchema(
        await documents.documentSummary(docIds, { summaryType: "page" }),
      );
      assertDocumentsResultsSchema(await documents.sectionSummaries(docIds));
      assertDocumentsResultsSchema(
        await documents.documentSummary(docIds, { summaryType: "section" }),
      );
    },
  );
});
