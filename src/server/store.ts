import { existsSync } from "node:fs";
import { copyFile, mkdir, open, readFile, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { GallerySchema, type Gallery } from "../shared/schema.js";
import { isValidSlug, newGalleryId } from "../shared/ids.js";
import type { Locale } from "../shared/i18n.js";

let galleriesRoot = process.env.LUMEN_GALLERIES_ROOT ?? join(process.cwd(), "galleries");

/** Test-only override; production code always uses LUMEN_GALLERIES_ROOT / ./galleries. */
export function setGalleriesRoot(root: string): void {
  galleriesRoot = root;
}

export function getGalleriesRoot(): string {
  return galleriesRoot;
}

export function galleryDir(slug: string): string {
  return join(galleriesRoot, slug);
}

export function galleryJsonPath(slug: string): string {
  return join(galleryDir(slug), "gallery.json");
}

export function galleryExists(slug: string): boolean {
  return existsSync(galleryJsonPath(slug));
}

export class GalleryLoadError extends Error {
  constructor(slug: string, cause: unknown) {
    super(
      `gallery.json for "${slug}" is invalid or corrupt. A backup may be available at ` +
        `gallery.json.bak — restore it manually (or via the studio) before retrying; it is never auto-overwritten.`,
      { cause },
    );
    this.name = "GalleryLoadError";
  }
}

export async function readGallery(slug: string): Promise<Gallery> {
  const raw = await readFile(galleryJsonPath(slug), "utf-8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new GalleryLoadError(slug, err);
  }
  if ((parsed as { schemaVersion?: unknown })?.schemaVersion !== 1) {
    throw new Error(
      `gallery.json for "${slug}" has an unsupported schemaVersion; this version of lumen only reads schemaVersion 1.`,
    );
  }
  const result = GallerySchema.safeParse(parsed);
  if (!result.success) throw new GalleryLoadError(slug, result.error);
  return result.data;
}

/** serialize -> gallery.json.tmp -> fsync -> copy current file to .bak -> rename tmp into place */
export async function writeGallery(slug: string, gallery: Gallery): Promise<void> {
  const dir = galleryDir(slug);
  await mkdir(dir, { recursive: true });
  const finalPath = galleryJsonPath(slug);
  const tmpPath = `${finalPath}.tmp`;
  const bakPath = `${finalPath}.bak`;
  const json = `${JSON.stringify(gallery, null, 2)}\n`;

  const handle = await open(tmpPath, "w");
  try {
    await handle.writeFile(json, "utf-8");
    await handle.sync();
  } finally {
    await handle.close();
  }

  if (existsSync(finalPath)) {
    await copyFile(finalPath, bakPath);
  }
  await rename(tmpPath, finalPath);
}

export async function createGallery(slug: string, title: string, locale: Locale = "en"): Promise<Gallery> {
  if (!isValidSlug(slug)) {
    throw new Error("slug must match [a-z0-9-]{3,60}");
  }
  if (galleryExists(slug)) {
    throw new Error(`gallery "${slug}" already exists`);
  }
  const gallery = GallerySchema.parse({
    schemaVersion: 1,
    galleryId: newGalleryId(),
    slug,
    title: { [locale]: title },
    defaultLocale: locale,
    media: [],
  });
  await mkdir(join(galleryDir(slug), "originals"), { recursive: true });
  await mkdir(join(galleryDir(slug), ".cache"), { recursive: true });
  await writeGallery(slug, gallery);
  return gallery;
}

export async function listGallerySlugs(): Promise<string[]> {
  if (!existsSync(galleriesRoot)) return [];
  const entries = await readdir(galleriesRoot, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory() && existsSync(join(galleriesRoot, e.name, "gallery.json"))).map((e) => e.name);
}
