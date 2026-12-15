import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3187",
    launchOptions: {
      executablePath: existsSync("/usr/bin/chromium")
        ? "/usr/bin/chromium"
        : undefined,
    },
  },
  webServer: {
    command: "node tests/browser-server.ts",
    env: {
      VITEST: "1",
      NODE_ENV: "test",
      APP_ORIGIN: "http://127.0.0.1:3187",
      WORKSPACE_V2_WRITES: "1",
    },
    url: "http://127.0.0.1:3187/api/health",
    reuseExistingServer: false,
  },
});
