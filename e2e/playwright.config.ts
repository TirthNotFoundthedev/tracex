import { defineConfig, devices } from "@playwright/test";

import { adminOrigin, officerOrigin } from "./lib/origins";

export default defineConfig({
  testDir: ".",
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [["html", { open: "never" }], ["list"]],
  outputDir: "test-results",
  use: {
    trace: "retain-on-failure",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : undefined,
  },
  projects: [
    {
      name: "officer",
      testMatch: "officer/**/*.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: officerOrigin,
      },
    },
    {
      name: "admin",
      testMatch: "admin/**/*.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: adminOrigin,
      },
    },
  ],
});
