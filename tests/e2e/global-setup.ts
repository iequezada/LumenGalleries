import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FullConfig } from "@playwright/test";
import { generateStressGallery } from "../../fixtures/generate.js";
import { exportGallery } from "../../src/server/exporter.js";
import { importFiles } from "../../src/server/importer.js";
import { buildViewerAssets, servePreview } from "../../src/server/preview.js";
import { createGallery, readGallery, setGalleriesRoot, writeGallery } from "../../src/server/store.js";
import { startStudio } from "../../src/server/studio-server.js";

const PORT = 4544;
const STUDIO_PORT = 5177;
const STRESS_COUNT = 24;
const GALLERIES = [
  ["e2e-masonry", "masonry"],
  ["e2e-justified", "justified"],
] as const;

export default async function globalSetup(_config: FullConfig): Promise<() => Promise<void>> {
  const galleriesRoot = await mkdtemp(join(tmpdir(), "lumen-e2e-galleries-"));
  const distRoot = await mkdtemp(join(tmpdir(), "lumen-e2e-dist-"));
  const fixturesDir = await mkdtemp(join(tmpdir(), "lumen-e2e-fixtures-"));

  setGalleriesRoot(galleriesRoot);
  await generateStressGallery(fixturesDir, STRESS_COUNT);

  const filenames = (await readdir(fixturesDir)).sort();
  const files = await Promise.all(
    filenames.map(async (filename) => ({ filename, data: await readFile(join(fixturesDir, filename)) })),
  );

  for (const [slug, layout] of GALLERIES) {
    await createGallery(slug, `E2E ${layout}`, "en");
    await importFiles(slug, files);
    const gallery = await readGallery(slug);
    gallery.layout = layout;
    await writeGallery(slug, gallery);
  }

  // extreme settings + Spanish default locale, for the Phase 7 customization/i18n E2E checks
  await createGallery("e2e-customization", "E2E Customization", "es");
  await importFiles("e2e-customization", files.slice(0, 4));
  const customGallery = await readGallery("e2e-customization");
  customGallery.title = { en: "E2E Customization", es: "Personalización E2E" };
  customGallery.settings.grid.gapPx = 32;
  customGallery.settings.grid.cornerRadiusPx = 24;
  customGallery.settings.captions.style = "prominent";
  await writeGallery("e2e-customization", customGallery);

  const allSlugs = [...GALLERIES.map(([slug]) => slug), "e2e-customization"];

  await buildViewerAssets();

  for (const slug of allSlugs) {
    const report = await exportGallery({ slug, distRoot });
    if (report.images.failed.length > 0) {
      throw new Error(`E2E fixture build failed for "${slug}": ${JSON.stringify(report.images.failed)}`);
    }
  }

  const server = servePreview(distRoot, "/", PORT, true);

  // Studio server for the happy-path walkthrough (studio.spec.ts). Its own isolated
  // galleries root, created after the static fixtures above so it doesn't disturb them
  // (those are served from already-exported static files, never touched again).
  const studioGalleriesRoot = await mkdtemp(join(tmpdir(), "lumen-e2e-studio-galleries-"));
  setGalleriesRoot(studioGalleriesRoot);
  const studioApp = await startStudio({ port: STUDIO_PORT, openInBrowser: false });

  return async () => {
    await studioApp.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
}
