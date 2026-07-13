import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import type { Gallery } from "../shared/schema.js";
import {
  generateDerivatives,
  generateDownloadDerivative,
  PIPELINE_VERSION,
  type DerivativeClass,
} from "./pipeline.js";

export interface ManifestEntry {
  contentHash: string;
  pipelineVersion: number;
  paramsFingerprint: string;
  files: string[];
}

export type BuildManifest = Record<string, ManifestEntry>;

/** Only settings that affect encoded pixels matter here: colors.background feeds flatten(). */
function paramsFingerprint(backgroundColor: string): string {
  return createHash("sha256").update(backgroundColor).digest("hex").slice(0, 8);
}

export async function readManifest(manifestPath: string): Promise<BuildManifest> {
  if (!existsSync(manifestPath)) return {};
  try {
    return JSON.parse(await readFile(manifestPath, "utf-8")) as BuildManifest;
  } catch {
    return {};
  }
}

export async function writeManifest(manifestPath: string, manifest: BuildManifest): Promise<void> {
  await mkdir(join(manifestPath, ".."), { recursive: true });
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf-8");
}

/** Deletes any file in dir not present in keep. Flat directories only (derivative filenames are unique). */
export async function sweepStale(dir: string, keep: ReadonlySet<string>): Promise<number> {
  if (!existsSync(dir)) return 0;
  const entries = await readdir(dir);
  let removed = 0;
  for (const name of entries) {
    if (name === ".gitkeep") continue;
    if (!keep.has(name)) {
      await rm(join(dir, name));
      removed++;
    }
  }
  return removed;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

export interface BuildProgress {
  processed: number;
  cached: number;
  total: number;
}

export interface RunPipelineOptions {
  gallery: Gallery;
  galleryDir: string;
  cacheDir: string;
  manifestPath: string;
  onProgress?: (progress: BuildProgress) => void;
  concurrency?: number;
}

export interface RunPipelineResult {
  total: number;
  processed: number;
  fromCache: number;
  failed: Array<{ mediaId: string; reason: string }>;
  derivativesWritten: number;
  staleRemoved: number;
  neededFilenames: ReadonlySet<string>;
}

const VIEWER_CLASSES: Array<Exclude<DerivativeClass, "dl">> = ["thumb", "grid", "hero", "light"];

/**
 * Regenerates only derivatives whose (contentHash, pipelineVersion, paramsFingerprint) changed,
 * then sweeps cacheDir of any file no longer needed by the current media list/settings.
 */
export async function runPipeline(options: RunPipelineOptions): Promise<RunPipelineResult> {
  const { gallery, galleryDir, cacheDir, manifestPath } = options;
  await mkdir(cacheDir, { recursive: true });

  const manifest = await readManifest(manifestPath);
  const fp = paramsFingerprint(gallery.settings.colors.background);
  const okMedia = gallery.media.filter((m) => m.status === "ok");

  const toGenerate: typeof okMedia = [];
  let fromCache = 0;
  for (const item of okMedia) {
    const entry = manifest[item.id];
    const upToDate =
      !!entry &&
      entry.pipelineVersion === PIPELINE_VERSION &&
      entry.paramsFingerprint === fp &&
      entry.files.every((f) => existsSync(join(cacheDir, f)));
    if (upToDate) {
      fromCache++;
    } else {
      toGenerate.push(item);
    }
  }

  const failed: Array<{ mediaId: string; reason: string }> = [];
  const nextManifest: BuildManifest = {};
  for (const item of okMedia) {
    if (manifest[item.id] && !toGenerate.includes(item)) nextManifest[item.id] = manifest[item.id]!;
  }

  let processed = 0;
  let derivativesWritten = 0;
  const concurrency = options.concurrency ?? Math.max(1, cpus().length - 1);
  await mapLimit(toGenerate, concurrency, async (item) => {
    try {
      const sourcePath = join(galleryDir, item.source);
      const derivatives = await generateDerivatives({
        sourcePath,
        mediaId: item.id,
        naturalWidth: item.width,
        backgroundColor: gallery.settings.colors.background,
        outDir: cacheDir,
        classes: VIEWER_CLASSES,
      });
      const files = derivatives.map((d) => d.filename);
      if (gallery.downloads.enabled) {
        const dl = await generateDownloadDerivative({
          sourcePath,
          mediaId: item.id,
          naturalWidth: item.width,
          backgroundColor: gallery.settings.colors.background,
          outDir: cacheDir,
        });
        files.push(dl.filename);
      }
      nextManifest[item.id] = { contentHash: item.id, pipelineVersion: PIPELINE_VERSION, paramsFingerprint: fp, files };
      processed++;
      derivativesWritten += files.length;
    } catch (err) {
      failed.push({ mediaId: item.id, reason: err instanceof Error ? err.message : String(err) });
    }
    options.onProgress?.({ processed, cached: fromCache, total: okMedia.length });
  });

  const neededFilenames = new Set<string>();
  for (const entry of Object.values(nextManifest)) {
    for (const f of entry.files) neededFilenames.add(f);
  }

  const staleRemoved = await sweepStale(cacheDir, neededFilenames);
  await writeManifest(manifestPath, nextManifest);

  return {
    total: okMedia.length,
    processed,
    fromCache,
    failed,
    derivativesWritten,
    staleRemoved,
    neededFilenames,
  };
}
