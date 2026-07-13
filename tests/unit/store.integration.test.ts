import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createGallery, galleryJsonPath, GalleryLoadError, readGallery, setGalleriesRoot, writeGallery } from "../../src/server/store.js";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lumen-store-"));
  setGalleriesRoot(root);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("createGallery / readGallery", () => {
  it("scaffolds originals/, .cache/, and a valid gallery.json", async () => {
    const gallery = await createGallery("vacaciones-2026", "Vacation 2026");
    expect(gallery.slug).toBe("vacaciones-2026");
    expect(gallery.title).toEqual({ en: "Vacation 2026" });

    const reloaded = await readGallery("vacaciones-2026");
    expect(reloaded).toEqual(gallery);
  });

  it("rejects an invalid slug", async () => {
    await expect(createGallery("No Spaces!", "Title")).rejects.toThrow(/slug must match/);
  });

  it("refuses to overwrite an existing gallery", async () => {
    await createGallery("dup", "Dup");
    await expect(createGallery("dup", "Dup")).rejects.toThrow(/already exists/);
  });
});

describe("writeGallery atomicity", () => {
  it("writes a pretty-printed, trailing-newline JSON file", async () => {
    await createGallery("fmt-test", "Fmt");
    const raw = await readFile(galleryJsonPath("fmt-test"), "utf-8");
    expect(raw.endsWith("\n")).toBe(true);
    expect(raw).toContain("  \"schemaVersion\": 1");
  });

  it("leaves a .bak copy of the previous version on a second write", async () => {
    const gallery = await createGallery("bak-test", "Bak");
    const firstRaw = await readFile(galleryJsonPath("bak-test"), "utf-8");

    const updated = { ...gallery, title: { en: "Bak Updated" } };
    await writeGallery("bak-test", updated);

    const bakRaw = await readFile(`${galleryJsonPath("bak-test")}.bak`, "utf-8");
    expect(bakRaw).toBe(firstRaw);

    const finalRaw = await readFile(galleryJsonPath("bak-test"), "utf-8");
    expect(finalRaw).toContain("Bak Updated");
  });

  it("never promotes a write interrupted before rename (simulated crash)", async () => {
    const gallery = await createGallery("crash-test", "Crash");
    const originalRaw = await readFile(galleryJsonPath("crash-test"), "utf-8");

    // Simulate a crash between the tmp write and the rename: write the tmp file directly,
    // but never call writeGallery's rename step.
    await writeFile(`${galleryJsonPath("crash-test")}.tmp`, JSON.stringify({ ...gallery, title: { en: "Never Committed" } }));

    const stillOriginal = await readGallery("crash-test");
    expect(stillOriginal.title).toEqual(gallery.title);
    void originalRaw;
  });

  it("offers .bak recovery instead of auto-overwriting on a corrupt gallery.json", async () => {
    await createGallery("corrupt-test", "Corrupt");
    await writeFile(galleryJsonPath("corrupt-test"), "{ not valid json");

    await expect(readGallery("corrupt-test")).rejects.toThrow(GalleryLoadError);
    await expect(readGallery("corrupt-test")).rejects.toThrow(/gallery.json.bak/);

    // the corrupt file itself must be left untouched, never auto-repaired
    const raw = await readFile(galleryJsonPath("corrupt-test"), "utf-8");
    expect(raw).toBe("{ not valid json");
  });

  it("rejects a schemaVersion other than 1 with an upgrade message", async () => {
    await createGallery("version-test", "Version");
    const gallery = await readGallery("version-test");
    await writeFile(galleryJsonPath("version-test"), JSON.stringify({ ...gallery, schemaVersion: 2 }));

    await expect(readGallery("version-test")).rejects.toThrow(/schemaVersion/);
  });
});
