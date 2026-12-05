import { defineConfig, devices } from "@playwright/test";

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
        baseURL: process.env.E2E_OFFICER_URL ?? "http://localhost:4173",
      },
    },
    {
      name: "admin",
      testMatch: "admin/**/*.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: process.env.E2E_ADMIN_URL ?? "http://localhost:4174",
      },
    },
  ],
});
