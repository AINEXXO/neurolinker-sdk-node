import { configDefaults, defineConfig } from "vitest/config";

// Live tests call a real NeuroLinker deployment. They run only with
// vitest.live.config.ts (`npm run test:live`), never with the unit tests.
export const LIVE_TEST_FILES = [
  "tests/**/e2e_*.test.ts",
  "tests/test_e2e_*.test.ts",
  "tests/test_smoke_*.test.ts",
];

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["tests/setup.ts"],
    exclude: [...configDefaults.exclude, ...LIVE_TEST_FILES],
  },
});
