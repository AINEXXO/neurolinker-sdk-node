import { defineConfig } from "vitest/config";
import { LIVE_TEST_FILES } from "./vitest.config.js";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["tests/setup.ts"],
    include: LIVE_TEST_FILES,
    // One shared extraction and per-run buckets for every live test file.
    globalSetup: ["tests/live_setup.ts"],
    testTimeout: Number(process.env.NEUROLINKER_E2E_TIMEOUT_S || 600) * 1000,
  },
});
