import { join } from "node:path";
import { expect, test } from "@playwright/test";

const STUDIO_URL = "http://127.0.0.1:5177";
const FIXTURES_DIR = new URL("../../fixtures/generated-studio-e2e/", import.meta.url).pathname;

test.describe("studio happy path (§6)", () => {
  test.beforeAll(async () => {
    const { generateFixtures } = await import("../../fixtures/generate.js");
    await generateFixtures(FIXTURES_DIR);
  });

  test("create -> import -> reorder/caption -> settings -> validate -> build -> preview", async ({ page }) => {
    const slug = `studio-walkthrough-${Date.now()}`;

    await page.goto(STUDIO_URL);
    await expect(page.locator("h1")).toHaveText("Lumen Studio");

    // create
    await page.getByLabel("Slug").fill(slug);
    await page.getByLabel("Title").fill("Studio Walkthrough");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.locator(".lm-editor")).toBeVisible({ timeout: 10000 });

    // import (drop zone's hidden file input) — explicit known-good filenames (avoid corrupt.jpg)
    const files = ["portrait.jpg", "landscape.jpg", "square.jpg"];
    await page.locator('.lm-dropzone input[type="file"]').setInputFiles(files.map((f) => join(FIXTURES_DIR, f)));
    await expect(page.locator(".lm-editor__item")).toHaveCount(3, { timeout: 10000 });

    // caption a photo via the drawer
    await page.locator(".lm-editor__thumb").first().click();
    await expect(page.locator(".lm-drawer")).toBeVisible();
    await page.getByLabel("English caption").fill("A test caption");
    await page.getByLabel("English caption").blur();
    await page.locator(".lm-drawer button", { hasText: "Close" }).click();

    // settings: switch to justified layout
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByLabel("Layout").selectOption("justified");
    await expect.poll(async () => (await page.getByLabel("Layout").inputValue())).toBe("justified");

    // build panel: validate should report the caption/layout state is fine (media exists, title set)
    await page.getByRole("button", { name: "Build" }).click();
    await page.getByRole("button", { name: "Validate", exact: true }).click();
    await expect(page.locator(".lm-build__validation")).toBeVisible();
    await expect(page.locator(".lm-build__validation .lm-errors")).toHaveCount(0);

    // export
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.locator(".lm-build__report")).toBeVisible({ timeout: 60000 });
    await expect(page.locator(".lm-build__report")).toContainText("processed");

    // embedded preview iframe serves the real export
    const frame = page.frameLocator('iframe[title="Gallery preview"]');
    await expect(frame.locator("#gallery-manifest")).toBeAttached({ timeout: 10000 });
  });
});
