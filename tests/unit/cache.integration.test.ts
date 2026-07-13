import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateFixtures } from "../../fixtures/generate.js";
import { importFiles } from "../../src/server/importer.js";
import { runPipeline } from "../../src/server/cache.js";
import { createGallery, galleryDir, readGallery, setGalleriesRoot, writeGallery } from "../../src/server/store.js";
import { derivativeFilename } from "../../src/server/pipeline.js";

let root: string;
let fixturesDir: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lumen-cache-"));
  setGalleriesRoot(root);
  fixturesDir = await mkdtemp(join(tmpdir(), "lumen-cache-fixtures-"));
  await generateFixtures(fixturesDir);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(fixturesDir, { recursive: true, force: true });
});

async function fixtureFile(name: string) {
  return readFile(join(fixturesDir, name));
}

function cacheDirFor(slug: string) {
  return join(galleryDir(slug), ".cache", "derivatives");
}

function manifestPathFor(slug: string) {
  return join(galleryDir(slug), ".cache", "build-manifest.json");
}

async function runFor(slug: string) {
  const gallery = await readGallery(slug);
  return runPipeline({
    gallery,
    galleryDir: galleryDir(slug),
    cacheDir: cacheDirFor(slug),
    manifestPath: manifestPathFor(slug),
  });
}

describe("runPipeline", () => {
  it("generates the full derivative ladder for a normal image and caches on rerun", async () => {
    await createGallery("cache-1", "Cache 1");
    await importFiles("cache-1", [{ filename: "landscape.jpg", data: await fixtureFile("landscape.jpg") }]);

    const first = await runFor("cache-1");
    expect(first.processed).toBe(1);
    expect(first.fromCache).toBe(0);
    expect(first.failed).toEqual([]);

    const files = await readdir(cacheDirFor("cache-1"));
    // thumb(1) + grid(9) + hero(9) + light(9, minus 3 that collide with hero's shared w2560) + dl(1) = 26
    expect(files.length).toBe(26);

    const second = await runFor("cache-1");
    expect(second.processed).toBe(0);
    expect(second.fromCache).toBe(1);
  });

  it("reprocesses zero images after a caption-only metadata edit", async () => {
    await createGallery("cache-2", "Cache 2");
    await importFiles("cache-2", [{ filename: "square.jpg", data: await fixtureFile("square.jpg") }]);
    await runFor("cache-2");

    const gallery = await readGallery("cache-2");
    gallery.media[0]!.caption = { en: "A caption" };
    await writeGallery("cache-2", gallery);

    const result = await runFor("cache-2");
    expect(result.processed).toBe(0);
    expect(result.fromCache).toBe(1);
  });

  it("reprocesses when the background color (a pixel-affecting setting) changes", async () => {
    await createGallery("cache-3", "Cache 3");
    await importFiles("cache-3", [{ filename: "square.jpg", data: await fixtureFile("square.jpg") }]);
    await runFor("cache-3");

    const gallery = await readGallery("cache-3");
    gallery.settings.colors.background = "#ffffff";
    await writeGallery("cache-3", gallery);

    const result = await runFor("cache-3");
    expect(result.processed).toBe(1);
    expect(result.fromCache).toBe(0);
  });

  it("emits a single natural-capped derivative per format for a tiny source", async () => {
    await createGallery("cache-4", "Cache 4");
    await importFiles("cache-4", [{ filename: "tiny.jpg", data: await fixtureFile("tiny.jpg") }]);
    const gallery = await readGallery("cache-4");
    const id = gallery.media[0]!.id;
    expect(gallery.media[0]!.width).toBe(200); // narrower than every configured class width

    await runFor("cache-4");
    const files = await readdir(cacheDirFor("cache-4"));
    // every class falls back to the same natural-capped w200, so all four classes collide onto
    // the same 3 (avif/webp/jpeg) files, and dl (also w200 jpeg) collides too: 3 total
    expect(files.length).toBe(3);
    expect(files).toContain(derivativeFilename(id, 200, "webp"));
  });

  it("converts a non-sRGB-ICC, EXIF-oriented source without failing", async () => {
    await createGallery("cache-5", "Cache 5");
    const result = await importFiles("cache-5", [
      { filename: "icc-oriented.tiff", data: await fixtureFile("icc-oriented.tiff") },
    ]);
    expect(result.errors).toEqual([]);

    const pipelineResult = await runFor("cache-5");
    expect(pipelineResult.failed).toEqual([]);

    const gallery = await readGallery("cache-5");
    const id = gallery.media[0]!.id;
    const gridJpeg = derivativeFilename(id, gallery.media[0]!.width < 480 ? gallery.media[0]!.width : 480, "jpeg");
    const outPath = join(cacheDirFor("cache-5"), gridJpeg);
    expect(existsSync(outPath)).toBe(true);
    const meta = await sharp(outPath).metadata();
    expect(meta.space).toBe("srgb");
    expect(meta.icc).toBeUndefined(); // metadata stripped on output
  });

  it("sweeps stale cache files when a media entry is removed", async () => {
    await createGallery("cache-6", "Cache 6");
    await importFiles("cache-6", [{ filename: "square.jpg", data: await fixtureFile("square.jpg") }]);
    await runFor("cache-6");
    const before = await readdir(cacheDirFor("cache-6"));
    expect(before.length).toBeGreaterThan(0);

    const gallery = await readGallery("cache-6");
    gallery.media = [];
    await writeGallery("cache-6", gallery);

    const result = await runFor("cache-6");
    expect(result.staleRemoved).toBe(before.length);
    const after = await readdir(cacheDirFor("cache-6"));
    expect(after).toEqual([]);
  });

  it("skips a media entry marked status:missing (excluded from processing and sweep)", async () => {
    await createGallery("cache-7", "Cache 7");
    await importFiles("cache-7", [{ filename: "square.jpg", data: await fixtureFile("square.jpg") }]);
    await runFor("cache-7");

    const gallery = await readGallery("cache-7");
    gallery.media[0]!.status = "missing";
    await writeGallery("cache-7", gallery);

    const result = await runFor("cache-7");
    expect(result.total).toBe(0);
    expect(result.staleRemoved).toBeGreaterThan(0);
  });

  it("does not write a download derivative when downloads are disabled", async () => {
    await createGallery("cache-8", "Cache 8");
    await importFiles("cache-8", [{ filename: "square.jpg", data: await fixtureFile("square.jpg") }]);
    const gallery = await readGallery("cache-8");
    gallery.downloads.enabled = false;
    await writeGallery("cache-8", gallery);

    await runFor("cache-8");
    const files = await readdir(cacheDirFor("cache-8"));
    // square.jpg is 1500px: thumb(1x1) + grid(3x3) + hero(1x3, only 1280 fits) + light(1x3, natural-capped) = 16, no dl
    expect(files.length).toBe(16);
  });
});
