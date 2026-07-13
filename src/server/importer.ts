import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import sharp from "sharp";
import { dedupeId, mediaIdFromHash } from "../shared/ids.js";
import type { MediaItem } from "../shared/schema.js";
import { galleryDir, readGallery, writeGallery } from "./store.js";

export const ACCEPTED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff"];

const REJECTED_EXTENSION_MESSAGES: Record<string, string> = {
  ".heic": "HEIC images are not supported",
  ".heif": "HEIC images are not supported",
  ".gif": "GIF images are not supported",
};

function isAcceptedExtension(filename: string): boolean {
  return ACCEPTED_EXTENSIONS.includes(extname(filename).toLowerCase());
}

export interface ProbeResult {
  width: number;
  height: number;
}

/** Fully decodes the file (catching truncated/corrupt data) and reads post-orientation dimensions. */
export async function probeBuffer(data: Uint8Array): Promise<ProbeResult> {
  const image = sharp(data);
  const meta = await image.metadata();
  if (!meta.width || !meta.height) throw new Error("corrupt or unsupported image");
  if (meta.pages && meta.pages > 1) throw new Error("animated images are not supported");
  try {
    await image.stats(); // forces a full decode pass; throws on truncated/corrupt data
  } catch {
    throw new Error("corrupt or unsupported image");
  }
  const swapped = !!meta.orientation && meta.orientation >= 5 && meta.orientation <= 8;
  return swapped ? { width: meta.height, height: meta.width } : { width: meta.width, height: meta.height };
}

export interface ImportFile {
  filename: string;
  data: Buffer;
}

export interface ImportError {
  filename: string;
  reason: string;
}

export interface ImportResult {
  added: MediaItem[];
  errors: ImportError[];
}

async function uniqueOriginalsName(dir: string, filename: string): Promise<string> {
  const ext = extname(filename);
  const base = filename.slice(0, filename.length - ext.length);
  let candidate = filename;
  let n = 2;
  while (existsSync(join(dir, candidate))) {
    candidate = `${base}-${n}${ext}`;
    n++;
  }
  return candidate;
}

/** Multipart file drop: copy into originals/ (sanitized, collision-safe names) -> probe+hash -> append entries. */
export async function importFiles(slug: string, files: ImportFile[]): Promise<ImportResult> {
  const gallery = await readGallery(slug);
  const originalsDir = join(galleryDir(slug), "originals");
  const existingIds = new Set(gallery.media.map((m) => m.id));
  const added: MediaItem[] = [];
  const errors: ImportError[] = [];

  for (const file of files) {
    const ext = extname(file.filename).toLowerCase();
    if (REJECTED_EXTENSION_MESSAGES[ext]) {
      errors.push({ filename: file.filename, reason: REJECTED_EXTENSION_MESSAGES[ext] });
      continue;
    }
    if (!isAcceptedExtension(file.filename)) {
      errors.push({ filename: file.filename, reason: "unsupported file type" });
      continue;
    }

    let probe: ProbeResult;
    try {
      probe = await probeBuffer(file.data);
    } catch (err) {
      errors.push({ filename: file.filename, reason: err instanceof Error ? err.message : "corrupt or unsupported image" });
      continue;
    }

    const baseId = mediaIdFromHash(file.data);
    const id = dedupeId(baseId, existingIds);
    existingIds.add(id);

    const safeName = file.filename.normalize("NFC").replace(/[\\/]/g, "-");
    const diskName = await uniqueOriginalsName(originalsDir, safeName);
    await writeFile(join(originalsDir, diskName), file.data);

    const item: MediaItem = {
      id,
      type: "image",
      source: `originals/${diskName}`,
      width: probe.width,
      height: probe.height,
      status: "ok",
    };
    gallery.media.push(item);
    added.push(item);
  }

  if (added.length > 0) await writeGallery(slug, gallery);
  return { added, errors };
}

async function walkOriginals(dir: string, baseDir: string = dir): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walkOriginals(full, baseDir)));
    } else if (entry.isFile() && isAcceptedExtension(entry.name)) {
      results.push(relative(baseDir, full).split(sep).join("/"));
    }
  }
  return results;
}

export interface RescanResult {
  added: string[];
  missing: string[];
  unchanged: string[];
  errors: ImportError[];
}

/**
 * Diffs originals/ against gallery.json by content hash (not path), so a manual rename on
 * disk is recognized as the same media instead of an add+remove. Never deletes entries.
 */
export async function rescanGallery(slug: string): Promise<RescanResult> {
  const gallery = await readGallery(slug);
  const originalsDir = join(galleryDir(slug), "originals");
  const relPaths = (await walkOriginals(originalsDir)).sort();

  const errors: ImportError[] = [];
  const diskEntries: { relPath: string; rawId: string; probe: ProbeResult }[] = [];
  for (const relPath of relPaths) {
    const data = await readFile(join(originalsDir, relPath));
    try {
      const probe = await probeBuffer(data);
      diskEntries.push({ relPath, rawId: mediaIdFromHash(data), probe });
    } catch (err) {
      errors.push({ filename: relPath, reason: err instanceof Error ? err.message : "corrupt or unsupported image" });
    }
  }

  // exact-duplicate-content ids get -2, -3 suffixes, assigned by originals-path sort order
  const usedIds = new Set<string>();
  const currentByFinalId = new Map<string, { relPath: string; probe: ProbeResult }>();
  for (const entry of diskEntries) {
    const finalId = dedupeId(entry.rawId, usedIds);
    usedIds.add(finalId);
    currentByFinalId.set(finalId, { relPath: entry.relPath, probe: entry.probe });
  }

  const added: string[] = [];
  const missing: string[] = [];
  const unchanged: string[] = [];

  for (const item of gallery.media) {
    const onDisk = currentByFinalId.get(item.id);
    if (onDisk) {
      item.source = `originals/${onDisk.relPath}`;
      item.status = "ok";
      unchanged.push(item.id);
      currentByFinalId.delete(item.id);
    } else {
      item.status = "missing";
      missing.push(item.id);
    }
  }

  for (const [id, onDisk] of currentByFinalId) {
    gallery.media.push({
      id,
      type: "image",
      source: `originals/${onDisk.relPath}`,
      width: onDisk.probe.width,
      height: onDisk.probe.height,
      status: "ok",
    });
    added.push(id);
  }

  await writeGallery(slug, gallery);
  return { added, missing, unchanged, errors };
}
