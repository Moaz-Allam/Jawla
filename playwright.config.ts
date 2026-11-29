import { defineConfig, devices } from "@playwright/test";

// Mobile-first (brief §31): the default project is a 390px phone; the journey must work there first.
const port = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "e2e",
  // Seeds the local staff accounts; refuses a non local Supabase (spec 0002). Run via npm run test:e2e.
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  // Spec 0010: PostHog now runs in e2e builds (to a local sink), adding a little work to every page;
  // journeys near the 30 s default timed out under parallel load.
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "mobile-390",
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true },
    },
  ],
  webServer: [
    // Spec 0010 AC-4: the local PostHog stand in; the e2e build's `/ingest` proxy points here.
    {
      command: "node e2e/support/ingest-sink.mjs",
      url: `http://127.0.0.1:${process.env.E2E_INGEST_PORT ?? 3199}/__events`,
      reuseExistingServer: !process.env.CI,
      timeout: 10_000,
    },
    {
      command: `npm run start -- --port ${port}`,
      url: `http://127.0.0.1:${port}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
