import { expect, test } from "@playwright/test";

const SLUG = "e2e-customization";

test.describe("customization & i18n", () => {
  test("gallery.defaultLocale (es) is used when no ?lang override and no matching browser language", async ({
    browser,
  }) => {
    // resolution order is ?lang -> navigator.languages -> gallery.defaultLocale -> "en", so this
    // check needs a browser locale that doesn't itself match "en"/"es" to reach the gallery default
    const context = await browser.newContext({ locale: "fr-FR" });
    const page = await context.newPage();
    await page.goto(`/${SLUG}/`);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.locator(".lm-hero__title")).toHaveText("Personalización E2E");
    await context.close();
  });

  test("?lang=en overrides the gallery default and flips visible strings", async ({ page }) => {
    await page.goto(`/${SLUG}/?lang=en`);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator(".lm-hero__title")).toHaveText("E2E Customization");
    // grid alt text falls back to the localized "Photograph N of M" string (no captions set)
    await expect(page.locator(".lm-grid__button img").first()).toHaveAttribute("alt", /^Photograph \d+ of \d+$/);
  });

  test("?lang override persists across a same-session reload via sessionStorage", async ({ page }) => {
    await page.goto(`/${SLUG}/?lang=en`);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.goto(`/${SLUG}/`); // no ?lang this time
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("locale switcher links to the other language via ?lang", async ({ page }) => {
    await page.goto(`/${SLUG}/?lang=es`);
    const switcher = page.locator(".lm-locale-switcher a");
    await expect(switcher).toHaveCount(2);
    const enLink = switcher.filter({ hasText: "English" });
    await expect(enLink).toHaveAttribute("href", /lang=en/);
  });

  test("grid gap and corner radius extremes are applied as CSS custom properties", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    const vars = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return { gap: style.getPropertyValue("--lm-gap").trim(), radius: style.getPropertyValue("--lm-radius").trim() };
    });
    expect(vars.gap).toBe("32px");
    expect(vars.radius).toBe("24px");

    const itemRadius = await page.locator(".lm-grid__item").first().evaluate((el) => getComputedStyle(el).borderRadius);
    expect(itemRadius).toBe("24px");
  });

  test("prominent caption style applies the larger/fully-opaque caption CSS variables", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    const vars = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        size: style.getPropertyValue("--lm-caption-size").trim(),
        opacity: style.getPropertyValue("--lm-caption-opacity").trim(),
      };
    });
    expect(vars.size).toBe("1rem");
    expect(vars.opacity).toBe("1");
  });
});
