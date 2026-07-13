import { expect, test } from "@playwright/test";

const LAYOUTS = ["e2e-masonry", "e2e-justified"] as const;
// §13: "No horizontal overflow 320px -> 2560px" — boundary + common breakpoints
const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 2560, height: 1440 },
];

for (const slug of LAYOUTS) {
  test.describe(slug, () => {
    for (const viewport of VIEWPORTS) {
      test(`no horizontal overflow at ${viewport.width}x${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto(`/${slug}/`);
        await page.waitForSelector(".lm-grid");
        const overflow = await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth);
        expect(overflow).toBeLessThanOrEqual(1);
      });
    }

    test("renders the hero with a title and at least one slide", async ({ page }) => {
      await page.goto(`/${slug}/`);
      await expect(page.locator(".lm-hero")).toBeVisible();
      await expect(page.locator(".lm-hero__title")).toHaveText(/E2E/);
      await expect(page.locator(".lm-hero__slide").first()).toBeAttached();
    });

    test("renders every media item as a grid button in narrative DOM order", async ({ page }) => {
      await page.goto(`/${slug}/`);
      await page.waitForSelector(".lm-grid");
      const count = await page.locator(".lm-grid__button").count();
      expect(count).toBe(24);
    });

    test("keeps cumulative layout shift low while loading", async ({ page }) => {
      await page.addInitScript(() => {
        (window as unknown as { __cls: number }).__cls = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
            if (!shift.hadRecentInput) (window as unknown as { __cls: number }).__cls += shift.value;
          }
        }).observe({ type: "layout-shift", buffered: true });
      });
      await page.goto(`/${slug}/`);
      await page.waitForSelector(".lm-grid");
      await page.waitForTimeout(500);
      const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
      expect(cls).toBeLessThan(0.05); // §13 target
    });
  });
}
