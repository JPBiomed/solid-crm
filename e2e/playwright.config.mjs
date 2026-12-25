import { defineConfig, devices } from "@playwright/test";
import { APP_PORT, APP_URL, POD_URL } from "./accounts.mjs";

/** The built app in a real browser, signed in to the throwaway server of pod.mjs. */
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.mjs",
  // One pod, shared: tests run in order rather than racing each other's writes.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: APP_URL,
    actionTimeout: 15_000,
    timezoneId: "Europe/Brussels",
    locale: "en-GB",
    screenshot: "only-on-failure",
    trace: process.env.CI ? "retain-on-failure" : "off",
  },
  webServer: [
    { command: "node pod.mjs", url: `${POD_URL}.well-known/openid-configuration`, timeout: 120_000, reuseExistingServer: false },
    // Always a fresh build: a stale dist/ would test yesterday's app.
    { command: `npm run build && npx vite preview --port ${APP_PORT} --strictPort`, cwd: "..", url: APP_URL, timeout: 180_000, reuseExistingServer: false },
  ],
});
