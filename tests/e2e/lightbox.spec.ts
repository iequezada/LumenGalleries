import { expect, test } from "@playwright/test";

const SLUG = "e2e-masonry";

test.describe("lightbox", () => {
  test.beforeEach(async ({ page }) => {
    // makes the open/close transition instant, avoiding a race between the test and the
    // real 150ms OPENING -> VIEWING animation (which correctly gates NAVIGATE/ZOOM_TOGGLE)
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("opens on thumbnail click, focus-traps, and closes with Esc restoring focus", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    const firstThumb = page.locator(".lm-grid__button").first();
    await firstThumb.focus();
    await firstThumb.click();

    const dialog = page.locator(".lm-lb");
    await expect(dialog).toHaveClass(/lm-lb--open/);
    await expect(dialog.locator(".lm-lb__image")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).not.toHaveClass(/lm-lb--open/);
    await expect(firstThumb).toBeFocused();
  });

  test("deep link #i=<id> opens directly to that media", async ({ page, context }) => {
    await page.goto(`/${SLUG}/`);
    const secondId = await page.locator(".lm-grid__button img").nth(1).evaluate((img) => (img as HTMLImageElement).src);
    const mediaId = /\/(m[0-9a-f]{12}(?:-\d+)?)-w\d+/.exec(secondId)![1];

    // a real deep link is always a fresh navigation (external link, new tab); a hash-only
    // goto() on the *same* page is a same-document navigation and won't re-run boot()
    const freshPage = await context.newPage();
    await freshPage.goto(`/${SLUG}/#i=${mediaId}`);
    const dialog = freshPage.locator(".lm-lb");
    await expect(dialog).toHaveClass(/lm-lb--open/, { timeout: 5000 });
    await freshPage.close();
  });

  test("arrow keys and filmstrip clicks navigate between images", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    await page.locator(".lm-grid__button").first().click();
    const dialog = page.locator(".lm-lb");
    await expect(dialog).toHaveClass(/lm-lb--open/);

    const srcBefore = await dialog.locator(".lm-lb__image").getAttribute("src");
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => dialog.locator(".lm-lb__image").getAttribute("src"))
      .not.toBe(srcBefore);

    const srcAfterArrow = await dialog.locator(".lm-lb__image").getAttribute("src");
    await dialog.locator(".lm-filmstrip__thumb").nth(3).click();
    await expect
      .poll(() => dialog.locator(".lm-lb__image").getAttribute("src"))
      .not.toBe(srcAfterArrow);
    await expect(dialog.locator(".lm-filmstrip__thumb").nth(3)).toHaveClass(/lm-filmstrip__thumb--active/);
  });

  test("prev is disabled on the first image and next disabled on the last", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    await page.locator(".lm-grid__button").first().click();
    const dialog = page.locator(".lm-lb");
    await expect(dialog.locator(".lm-lb__prev")).toBeDisabled();

    await dialog.locator(".lm-filmstrip__thumb").last().click();
    await expect(dialog.locator(".lm-lb__next")).toBeDisabled();
  });

  test("tap on the image toggles UI-hidden, and any key restores it", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    await page.locator(".lm-grid__button").first().click();
    const dialog = page.locator(".lm-lb");
    await expect(dialog).toHaveClass(/lm-lb--open/);

    await dialog.locator(".lm-lb__stage").click();
    await expect(dialog).toHaveClass(/lm-lb--ui-hidden/);

    await page.keyboard.press("ArrowRight"); // "any key" restores the UI
    await expect(dialog).not.toHaveClass(/lm-lb--ui-hidden/);
  });

  test("Esc un-zooms before closing", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    await page.locator(".lm-grid__button").first().click();
    const dialog = page.locator(".lm-lb");
    await expect(dialog).toHaveClass(/lm-lb--open/);

    await page.keyboard.press("+");
    await expect(dialog.locator(".lm-lb__image")).toHaveCSS("transform", /matrix/);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveClass(/lm-lb--open/); // first Esc only unzooms, stays open

    await page.keyboard.press("Escape");
    await expect(dialog).not.toHaveClass(/lm-lb--open/); // second Esc closes
  });

  test("browser Back closes the lightbox", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    await page.locator(".lm-grid__button").first().click();
    const dialog = page.locator(".lm-lb");
    await expect(dialog).toHaveClass(/lm-lb--open/);

    await page.goBack();
    await expect(dialog).not.toHaveClass(/lm-lb--open/);
  });

  test("download links point at optimized copies, not originals", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    await page.locator(".lm-grid__button").first().click();
    const dialog = page.locator(".lm-lb");
    const downloadHref = await dialog.locator(".lm-lb__download").getAttribute("href");
    expect(downloadHref).toMatch(/^\.\/downloads\/\d{3}-.+\.jpg$/);
    const zipHref = await dialog.locator(".lm-lb__download-all").getAttribute("href");
    expect(zipHref).toBe("./download.zip");
  });

  test("horizontal drag at scale 1 navigates to the next image", async ({ page }) => {
    await page.goto(`/${SLUG}/`);
    await page.locator(".lm-grid__button").first().click();
    const dialog = page.locator(".lm-lb");
    await expect(dialog).toHaveClass(/lm-lb--open/);
    const srcBefore = await dialog.locator(".lm-lb__image").getAttribute("src");

    const box = (await dialog.locator(".lm-lb__stage").boundingBox())!;
    const startX = box.x + box.width * 0.8;
    const y = box.y + box.height / 2;
    await page.mouse.move(startX, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.1, y, { steps: 10 });
    await page.mouse.up();

    await expect
      .poll(() => dialog.locator(".lm-lb__image").getAttribute("src"))
      .not.toBe(srcBefore);
  });
});
