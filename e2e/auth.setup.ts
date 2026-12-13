import { expect, test as setup } from "@playwright/test";
import { AUTH_STATE } from "./paths";

/**
 * Signs in once and saves the session for every smoke test.
 *
 * - Password mode (CI: a production build with a throwaway APP_PASSWORD): fills the
 *   password form on /login, which signs in as the owner user.
 * - Open-access local development (no auth configured): there is no login, so the state
 *   is saved empty and every request already acts as the owner.
 *
 * It never weakens the production fail-closed guard: a production build without any auth
 * answers 503, so CI configures the password fallback instead.
 */
setup("sign in", async ({ page }) => {
  await page.goto("/login");
  const password = page.locator("input#password");
  const secret = process.env.E2E_APP_PASSWORD ?? process.env.APP_PASSWORD;
  // isVisible() does not wait: with a password configured, wait for the form instead of
  // racing the first render (which would save an empty session and fail every test).
  const asksForPassword = secret
    ? await password.waitFor({ state: "visible", timeout: 15_000 }).then(() => true)
    : await password.isVisible();
  if (asksForPassword) {
    if (!secret) throw new Error("The server asks for a password: set E2E_APP_PASSWORD (or APP_PASSWORD) for the e2e run.");
    await password.fill(secret);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForURL((url) => url.pathname !== "/login");
    await expect(page.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();
  }
  await page.context().storageState({ path: AUTH_STATE });
});
