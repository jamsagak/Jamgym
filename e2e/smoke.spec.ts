import { expect, test, type Page } from "@playwright/test";

/**
 * Smoke tests: the main screens render for a signed-in member with a routine (the owner,
 * prepared by e2e/fixture.ts in CI) and the tab bar moves between them. They only read:
 * nothing is logged or changed, so they can also run against the local dev server.
 */

// The Next.js dev indicator (development only) sits over the "Hoy" tab and would catch its clicks.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none !important; }";
      document.head.append(style);
    });
  });
});

const nav = (page: Page) => page.getByRole("navigation", { name: "Navegación principal" });
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the login page renders", async ({ page }) => {
    const response = await page.goto("/login");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
    // Password mode shows "Entrar"; open-access development shows "Entrar como usuario de prueba".
    await expect(page.getByRole("button", { name: /^Entrar/ }).first()).toBeVisible();
  });
});

test("Hoy renders", async ({ page }) => {
  await page.goto("/");
  await expect(title(page, "Hoy")).toBeVisible();
  await expect(nav(page).getByRole("link", { name: "Hoy" })).toHaveAttribute("aria-current", "page");
});

test("the tab bar moves between the main screens", async ({ page }) => {
  await page.goto("/");
  await expect(title(page, "Hoy")).toBeVisible();

  const tabs = [
    { tab: "Rutina", heading: "Mi rutina", path: "/rutina" },
    { tab: "Ejercicios", heading: "Ejercicios", path: "/ejercicios" },
    { tab: "Perfil", heading: "Perfil", path: "/perfil" },
    { tab: "Hoy", heading: "Hoy", path: "/" },
  ];
  for (const { tab, heading, path } of tabs) {
    await nav(page).getByRole("link", { name: tab }).click();
    await expect(page).toHaveURL((url) => url.pathname === path);
    await expect(title(page, heading)).toBeVisible();
    await expect(nav(page).getByRole("link", { name: tab })).toHaveAttribute("aria-current", "page");
  }
});

test("a routine day renders its exercises", async ({ page }) => {
  await page.goto("/rutina");
  await expect(title(page, "Mi rutina")).toBeVisible();

  // Training days are collapsible cards (rest days are plain sections).
  const day = page.locator('details[id^="dia-"]').first();
  await expect(day).toBeVisible();
  if (!(await day.evaluate((el) => (el as HTMLDetailsElement).open))) await day.locator("summary").click();

  await expect(day.locator('a[href^="/ejercicios/"]').first()).toBeVisible();
  await expect(day.getByRole("link", { name: /^Editar / })).toBeVisible();
});

test("Perfil renders", async ({ page }) => {
  await page.goto("/perfil");
  await expect(title(page, "Perfil")).toBeVisible();
  await expect(page.getByRole("region", { name: /^Perfil de / })).toBeVisible();
});
