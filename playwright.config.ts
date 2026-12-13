import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3001",
    launchOptions: {
      executablePath: existsSync("/usr/bin/chromium")
        ? "/usr/bin/chromium"
        : undefined,
    },
  },
  webServer: {
    command: "pnpm start",
    env: { DISABLE_WORKER: "1" },
    url: "http://127.0.0.1:3001/api/health",
    reuseExistingServer: !process.env.CI,
  },
});
