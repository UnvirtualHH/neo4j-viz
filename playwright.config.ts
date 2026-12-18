import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests: the app in Chromium against a real Neo4j.
 *
 * Locally: `pnpm db:up`, then `pnpm e2e`. The database defaults to the one
 * from docker-compose; NEO4J_URI, NEO4J_USER and NEO4J_PASSWORD point
 * elsewhere. The tests create their own data (label `E2E`, names starting
 * with "e2e ") and remove it again, so the rest of the database stays as
 * it is.
 */
// The port from vite.config.ts. Vite allows one dev server per project, so
// a running `pnpm dev` is used as it is.
const port = 3000;

export default defineConfig({
  testDir: "e2e",
  // One database for all tests: run them one after the other.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1280, height: 800 },
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // The dev server, not the build: tests read the graph through the
  // development handle window.__graph.
  webServer: {
    command: "pnpm dev --strictPort",
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
