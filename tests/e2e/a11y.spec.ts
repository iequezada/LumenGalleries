import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const SLUG = "e2e-masonry";

test.describe("accessibility (axe)", () => {
  test("hero + grid have no critical/serious violations", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    await page.waitForSelector(".lm-grid");
    const results = await new AxeBuilder({ page }).include(".lm-hero").include(".lm-grid-container").analyze();
    const serious = results.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
    expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
  });

  test("open lightbox has no critical/serious violations", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/${SLUG}/`);
    await page.locator(".lm-grid__button").first().click();
    await expect(page.locator(".lm-lb")).toHaveClass(/lm-lb--open/);
    const results = await new AxeBuilder({ page }).include(".lm-lb").analyze();
    const serious = results.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
    expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
  });

  test("every page has a correct lang attribute and no third-party requests", async ({ page }) => {
    const requests: string[] = [];
    page.on("request", (req) => requests.push(req.url()));
    await page.goto(`/${SLUG}/`);
    await page.waitForSelector(".lm-grid");
    await expect(page.locator("html")).toHaveAttribute("lang", /^(en|es)$/);
    const thirdParty = requests.filter((url) => !url.startsWith("http://127.0.0.1:4544/"));
    expect(thirdParty, JSON.stringify(thirdParty, null, 2)).toEqual([]);
  });
});
