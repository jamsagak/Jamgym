import { defineConfig, devices } from "@playwright/test";
import { AUTH_STATE } from "./e2e/paths";

/**
 * End-to-end smoke tests (e2e/). Two ways to run them:
 *
 * - Against a server that is already running: E2E_BASE_URL=http://localhost:3000 npm run test:e2e
 *   (for example the local dev server; in open-access development there is no login).
 * - Without E2E_BASE_URL: Playwright starts the production standalone build on :3100
 *   (`npm run build` first, plus the static files copied as in the Dockerfile; see README "CI").
 *
 * When the server asks for a login, e2e/auth.setup.ts signs in once with the APP_PASSWORD
 * fallback (E2E_APP_PASSWORD, else APP_PASSWORD) and every test reuses that session.
 * Local runs use the installed Microsoft Edge (no browser download); CI uses Playwright's Chromium.
 */
const PORT = 3100;
const externalBaseUrl = process.env.E2E_BASE_URL;
const baseURL = externalBaseUrl ?? `http://127.0.0.1:${PORT}`;
const ci = Boolean(process.env.CI);
const channel = process.env.E2E_BROWSER_CHANNEL ?? (ci ? undefined : "msedge");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  // The dev server compiles each page on its first visit, so local runs get more time.
  timeout: externalBaseUrl ? 120_000 : 30_000,
  expect: { timeout: externalBaseUrl ? 30_000 : 10_000 },
  reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    locale: "es-PE",
    // The PWA service worker could answer navigations from its cache; tests always hit the server.
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/, use: { channel } },
    {
      name: "mobile",
      testMatch: /\.spec\.ts/,
      dependencies: ["setup"],
      use: {
        ...devices["Pixel 7"],
        // Pixel 7 defaults to Chromium; keep the chosen channel (Edge locally).
        channel,
        storageState: AUTH_STATE,
      },
    },
  ],
  webServer: externalBaseUrl
    ? undefined
    : {
        // The standalone server of `next build` (output: "standalone"), as in the Dockerfile.
        command: "node .next/standalone/server.js",
        url: `${baseURL}/login`,
        timeout: 60_000,
        reuseExistingServer: !ci,
        env: { PORT: String(PORT), HOSTNAME: "127.0.0.1" },
        stdout: "pipe",
        stderr: "pipe",
      },
});
