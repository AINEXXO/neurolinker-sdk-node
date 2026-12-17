import { describe, expect, it } from "vitest";
import { NeuroLinker } from "../../src/index.js";
import { waitForTerminalStatus } from "../../src/polling.js";
import { LIVE } from "../e2e_helpers.js";
import { pickTextDenseModel, textDenseEmbeddings } from "../live_support.js";

describe("e2e embedding — full flow", () => {
  it.skipIf(!LIVE)(
    "listModels → submit → wait until completed → results (with real bytes)",
    { timeout: 1_200_000 },
    async () => {
      const bucketUid = LIVE!.buckets.embedding;
      const client = NeuroLinker.fromEnv();

      const models = await client.embedding.listModels();
      const model = pickTextDenseModel(models);
      console.log(`[embedding e2e] picked model: ${model.name}`);

      const submit = await client.embedding.jobs.create({
        bucketUid: bucketUid,
        embeddings: textDenseEmbeddings(model),
      });
      const jobUid = (submit as Record<string, unknown>).job_uid as string;
      expect(typeof jobUid).toBe("string");
      expect(jobUid.length).toBeGreaterThan(0);
      console.log(`[embedding e2e] submitted job ${jobUid}`);

      const final = await waitForTerminalStatus<Record<string, unknown>>({
        fetchStatus: () => client.embedding.jobs.get(bucketUid, jobUid),
        extractStatus: (r) => {
          const s = (r as Record<string, unknown>).status;
          return typeof s === "string" ? s : undefined;
        },
        timeoutS: 1100,
        pollIntervalS: 2,
        pollMaxIntervalS: 10,
        terminalStates: new Set(["completed", "failed"]),
        identifier: `embedding job ${jobUid}`,
      });
      console.log(`[embedding e2e] final status: ${(final as any).status}`);
      expect((final as any).status).toBe("completed");

      const files = await client.embedding.results(bucketUid);
      expect(typeof files).toBe("object");
      const names = Object.keys(files);
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) {
        expect(typeof name).toBe("string");
        expect(name.length).toBeGreaterThan(0);
        expect(Buffer.isBuffer(files[name])).toBe(true);
        expect(files[name].length).toBeGreaterThan(0);
      }
      console.log(
        `[embedding e2e] downloaded ${names.length} files: ${names
          .map((n) => `${n} (${files[n].length}B)`)
          .join(", ")}`,
      );
    },
  );
});
