import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateFixtures } from "../../fixtures/generate.js";
import { importFiles, rescanGallery } from "../../src/server/importer.js";
import { createGallery, galleryDir, readGallery, setGalleriesRoot } from "../../src/server/store.js";

let root: string;
let fixturesDir: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lumen-importer-"));
  setGalleriesRoot(root);
  fixturesDir = await mkdtemp(join(tmpdir(), "lumen-fixtures-"));
  await generateFixtures(fixturesDir);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(fixturesDir, { recursive: true, force: true });
});

async function fixtureFile(name: string): Promise<Buffer> {
  return readFile(join(fixturesDir, name));
}

describe("importFiles", () => {
  it("imports valid images, probing post-orientation dimensions", async () => {
    await createGallery("gal-1", "G1");
    const result = await importFiles("gal-1", [
      { filename: "portrait.jpg", data: await fixtureFile("portrait.jpg") },
      { filename: "landscape.jpg", data: await fixtureFile("landscape.jpg") },
    ]);
    expect(result.errors).toEqual([]);
    expect(result.added).toHaveLength(2);
    const portrait = result.added.find((m) => m.source.includes("portrait"));
    expect(portrait?.width).toBe(2000);
    expect(portrait?.height).toBe(3000);

    const gallery = await readGallery("gal-1");
    expect(gallery.media).toHaveLength(2);
  });

  it("swaps width/height for EXIF-oriented sources", async () => {
    await createGallery("gal-2", "G2");
    const result = await importFiles("gal-2", [
      { filename: "icc-oriented.tiff", data: await fixtureFile("icc-oriented.tiff") },
    ]);
    expect(result.errors).toEqual([]);
    // source was created 1200x900 with orientation 6 -> post-orientation swap
    expect(result.added[0]?.width).toBe(900);
    expect(result.added[0]?.height).toBe(1200);
  });

  it("rejects a corrupt file with a per-file error and continues with the rest", async () => {
    await createGallery("gal-3", "G3");
    const result = await importFiles("gal-3", [
      { filename: "corrupt.jpg", data: await fixtureFile("corrupt.jpg") },
      { filename: "tiny.jpg", data: await fixtureFile("tiny.jpg") },
    ]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.filename).toBe("corrupt.jpg");
    expect(result.added).toHaveLength(1);
    expect(result.added[0]?.source).toContain("tiny");
  });

  it("preserves unicode filenames (NFC-normalized)", async () => {
    await createGallery("gal-4", "G4");
    const result = await importFiles("gal-4", [
      { filename: "día-de-muertos-señal.jpg", data: await fixtureFile("día-de-muertos-señal.jpg") },
    ]);
    expect(result.errors).toEqual([]);
    expect(result.added[0]?.source).toBe("originals/día-de-muertos-señal.jpg".normalize("NFC"));
  });

  it("assigns a -2 suffix id to exact duplicate content", async () => {
    await createGallery("gal-5", "G5");
    const bytes = await fixtureFile("square.jpg");
    const result = await importFiles("gal-5", [
      { filename: "square.jpg", data: bytes },
      { filename: "square-copy.jpg", data: bytes },
    ]);
    expect(result.errors).toEqual([]);
    const ids = result.added.map((m) => m.id);
    expect(ids[1]).toBe(`${ids[0]}-2`);
  });
});

describe("rescanGallery", () => {
  it("adds files found directly on disk, preserving nested subfolders", async () => {
    await createGallery("res-1", "R1");
    const originals = join(galleryDir("res-1"), "originals");
    await mkdir(join(originals, "nested-a"), { recursive: true });
    await writeFile(join(originals, "nested-a", "photo.jpg"), await fixtureFile("nested-a/photo.jpg"));
    await writeFile(join(originals, "square.jpg"), await fixtureFile("square.jpg"));

    const result = await rescanGallery("res-1");
    expect(result.added).toHaveLength(2);
    expect(result.errors).toEqual([]);

    const gallery = await readGallery("res-1");
    const sources = gallery.media.map((m) => m.source).sort();
    expect(sources).toEqual(["originals/nested-a/photo.jpg", "originals/square.jpg"]);
  });

  it("flags removed files as missing without deleting the entry", async () => {
    await createGallery("res-2", "R2");
    const originals = join(galleryDir("res-2"), "originals");
    const filePath = join(originals, "square.jpg");
    await writeFile(filePath, await fixtureFile("square.jpg"));
    await rescanGallery("res-2");

    await rm(filePath);
    const result = await rescanGallery("res-2");
    expect(result.missing).toHaveLength(1);

    const gallery = await readGallery("res-2");
    expect(gallery.media).toHaveLength(1);
    expect(gallery.media[0]?.status).toBe("missing");
  });

  it("recognizes a same-content rename as unchanged (not add+remove)", async () => {
    await createGallery("res-3", "R3");
    const originals = join(galleryDir("res-3"), "originals");
    const bytes = await fixtureFile("square.jpg");
    await writeFile(join(originals, "old-name.jpg"), bytes);
    const first = await rescanGallery("res-3");
    expect(first.added).toHaveLength(1);
    const idBefore = (await readGallery("res-3")).media[0]?.id;

    await rm(join(originals, "old-name.jpg"));
    await writeFile(join(originals, "new-name.jpg"), bytes);
    const second = await rescanGallery("res-3");

    expect(second.added).toEqual([]);
    expect(second.missing).toEqual([]);
    expect(second.unchanged).toEqual([idBefore]);

    const gallery = await readGallery("res-3");
    expect(gallery.media).toHaveLength(1);
    expect(gallery.media[0]?.source).toBe("originals/new-name.jpg");
  });

  it("skips a corrupt file on disk with a per-file error", async () => {
    await createGallery("res-4", "R4");
    const originals = join(galleryDir("res-4"), "originals");
    await writeFile(join(originals, "corrupt.jpg"), await fixtureFile("corrupt.jpg"));
    await writeFile(join(originals, "tiny.jpg"), await fixtureFile("tiny.jpg"));

    const result = await rescanGallery("res-4");
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.filename).toBe("corrupt.jpg");
    expect(result.added).toHaveLength(1);
  });
});
