import { defineConfig, devices } from "@playwright/test";

// The e2e tests drive the built pages the way a reader does: fraktul.dev at /, and fraktul's own map at
// /fraktuls/fraktul/ (built without FRAKTUL_SITE, so it is the page `fraktul build` gives every user).
// E2E_PORT lets two checkouts run their suites at once.
const PORT = Number(process.env.E2E_PORT ?? 8099);
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", viewport: { width: 1280, height: 800 } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  webServer: {
    command: `npm run e2e:build && node e2e/serve.ts e2e-dist ${PORT}`,
    url: `http://localhost:${PORT}/fraktuls/fraktul/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
