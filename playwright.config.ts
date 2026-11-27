import { defineConfig } from "@playwright/test";

export const PORT = 9123;
export const CONTEXT = "/people/test/stuff";
export const DB_ROOT = "test-results/e2e-db";

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    permissions: ["camera"],
    launchOptions: {
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
    },
  },
  webServer: {
    command: `rm -rf ${DB_ROOT} && node server/src/main.ts`,
    url: `http://localhost:${PORT}${CONTEXT}/login`,
    reuseExistingServer: false,
    env: {
      STUFF_HTTP_PORT: String(PORT),
      STUFF_CONTEXT: CONTEXT,
      STUFF_DB_ROOT: DB_ROOT,
      STUFF_DEV_LOGIN: "1",
      APPLICATION_SECRET: "e2e-test-secret-e2e-test-secret-e2e-test-secret",
      STUFF_LOG_LEVEL: "warn",
    },
  },
});
