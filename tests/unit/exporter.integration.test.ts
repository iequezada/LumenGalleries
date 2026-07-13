import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateFixtures } from "../../fixtures/generate.js";
import { importFiles } from "../../src/server/importer.js";
import { ExportValidationError, exportGallery } from "../../src/server/exporter.js";
import { createGallery, galleryDir, readGallery, setGalleriesRoot, writeGallery } from "../../src/server/store.js";

let root: string;
let distRoot: string;
let fixturesDir: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lumen-export-"));
  setGalleriesRoot(root);
  distRoot = await mkdtemp(join(tmpdir(), "lumen-export-dist-"));
  fixturesDir = await mkdtemp(join(tmpdir(), "lumen-export-fixtures-"));
  await generateFixtures(fixturesDir);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(distRoot, { recursive: true, force: true });
  await rm(fixturesDir, { recursive: true, force: true });
});

async function fixtureFile(name: string) {
  return readFile(join(fixturesDir, name));
}

async function allFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) results.push(...(await allFiles(full)));
    else results.push(full);
  }
  return results;
}

describe("exportGallery", () => {
  it("blocks export with actionable errors when the gallery has no media", async () => {
    await createGallery("exp-empty", "Empty");
    await expect(exportGallery({ slug: "exp-empty", distRoot })).rejects.toThrow(ExportValidationError);
  });

  it("blocks export when a media entry is missing", async () => {
    await createGallery("exp-missing", "Missing");
    await importFiles("exp-missing", [{ filename: "square.jpg", data: await fixtureFile("square.jpg") }]);
    const gallery = await readGallery("exp-missing");
    gallery.media[0]!.status = "missing";
    await writeGallery("exp-missing", gallery);
    await expect(exportGallery({ slug: "exp-missing", distRoot })).rejects.toThrow(/missing/);
  });

  it("produces a self-contained export: no originals, no source filenames, no studio code", async () => {
    await createGallery("exp-audit", "Export Audit");
    await importFiles("exp-audit", [
      { filename: "landscape.jpg", data: await fixtureFile("landscape.jpg") },
      { filename: "portrait.jpg", data: await fixtureFile("portrait.jpg") },
    ]);

    const report = await exportGallery({ slug: "exp-audit", distRoot });
    expect(report.images.failed).toEqual([]);

    const outDir = join(distRoot, "exp-audit");
    const files = (await allFiles(outDir)).map((f) => f.slice(outDir.length + 1));

    expect(files).toContain("index.html");
    expect(files.some((f) => f.startsWith("originals/"))).toBe(false);
    // media/ is content-addressed: original filenames must never leak into it (downloads/
    // legitimately derives human-readable names from originals, by design — see below)
    expect(files.some((f) => f.startsWith("media/") && (f.includes("landscape") || f.includes("portrait")))).toBe(false);
    expect(files.some((f) => f.endsWith(".tsx"))).toBe(false);
    expect(files.some((f) => f.includes("studio"))).toBe(false);

    // media/ only contains content-addressed derivative names, plus the one fixed-name
    // exception: og.jpg (the Open Graph image, §13)
    const mediaFiles = files.filter((f) => f.startsWith("media/") && f !== "media/og.jpg");
    expect(mediaFiles.length).toBeGreaterThan(0);
    for (const f of mediaFiles) {
      expect(f).toMatch(/^media\/m[0-9a-f]{12}(-\d+)?-w\d+\.(avif|webp|jpg)$/);
    }
    expect(files).toContain("media/og.jpg");

    // downloads/ uses human-friendly NNN-name.jpg, not original filenames
    const downloadFiles = files.filter((f) => f.startsWith("downloads/"));
    expect(downloadFiles.sort()).toEqual(["downloads/001-landscape.jpg", "downloads/002-portrait.jpg"]);
    expect(files).toContain("download.zip");

    const html = await readFile(join(outDir, "index.html"), "utf-8");
    expect(html).toContain('id="gallery-manifest"');
    expect(html).not.toContain("originals/");
    expect(html).toContain('<meta property="og:image" content="./media/og.jpg">');
  });

  it("names the export folder <slug>-<token> and sets noindex for unlisted galleries", async () => {
    await createGallery("exp-unlisted", "Unlisted");
    await importFiles("exp-unlisted", [{ filename: "square.jpg", data: await fixtureFile("square.jpg") }]);
    const gallery = await readGallery("exp-unlisted");
    gallery.visibility = "unlisted";
    gallery.unlistedToken = "0123456789abcdef";
    await writeGallery("exp-unlisted", gallery);

    await exportGallery({ slug: "exp-unlisted", distRoot });

    const outDir = join(distRoot, "exp-unlisted-0123456789abcdef");
    expect(existsSync(outDir)).toBe(true);
    const html = await readFile(join(outDir, "index.html"), "utf-8");
    expect(html).toContain('content="noindex, nofollow"');
  });

  it("omits downloads/ and download.zip when downloads are disabled", async () => {
    await createGallery("exp-nodl", "No Downloads");
    await importFiles("exp-nodl", [{ filename: "square.jpg", data: await fixtureFile("square.jpg") }]);
    const gallery = await readGallery("exp-nodl");
    gallery.downloads.enabled = false;
    await writeGallery("exp-nodl", gallery);

    await exportGallery({ slug: "exp-nodl", distRoot });
    const outDir = join(distRoot, "exp-nodl");
    expect(existsSync(join(outDir, "downloads"))).toBe(false);
    expect(existsSync(join(outDir, "download.zip"))).toBe(false);
  });
});
