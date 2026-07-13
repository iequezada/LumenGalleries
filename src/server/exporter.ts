import { existsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cleanFilename, downloadFilename } from "../shared/ids.js";
import { pick } from "../shared/i18n.js";
import type { Gallery, Settings } from "../shared/schema.js";
import { runPipeline, sweepStale, type BuildProgress } from "./cache.js";
import { DERIVATIVE_MATRIX, derivativeFilename, generateOgImage, resolveWidths } from "./pipeline.js";
import { galleryDir, readGallery } from "./store.js";
import { validateGallery } from "./validate.js";
import { buildZip } from "./zip.js";
import { selectHeroSlides } from "../viewer/hero.js";

const TEMPLATE_PATH = new URL("../../templates/index.template.html", import.meta.url).pathname;
const VIEWER_ASSETS_DIR = new URL("../../dist/viewer/assets", import.meta.url).pathname;
const DIST_GALLERIES_ROOT = new URL("../../dist/galleries", import.meta.url).pathname;

export class ExportValidationError extends Error {
  constructor(public readonly errors: string[]) {
    super(`export blocked by validation errors:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
    this.name = "ExportValidationError";
  }
}

export interface ExportOptions {
  slug: string;
  distRoot?: string;
  onProgress?: (progress: BuildProgress) => void;
}

export interface BuildReport {
  images: { total: number; processed: number; fromCache: number; failed: Array<{ mediaId: string; reason: string }> };
  derivativesWritten: number;
  staleRemoved: number;
  exportBytes: number;
  zipBytes: number | null;
  durationMs: number;
  warnings: string[];
}

const FONT_STACKS: Record<Settings["typography"]["fontStack"], string> = {
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"SF Mono", Consolas, monospace',
};

const CAPTION_STYLES: Record<Settings["captions"]["style"], { size: string; opacity: string }> = {
  subtle: { size: "0.85rem", opacity: "0.75" },
  prominent: { size: "1rem", opacity: "1" },
};

function buildCssVars(settings: Settings): string {
  const caption = CAPTION_STYLES[settings.captions.style];
  const vars: Record<string, string> = {
    "--lm-bg": settings.colors.background,
    "--lm-fg": settings.colors.foreground,
    "--lm-accent": settings.colors.accent,
    "--lm-font": FONT_STACKS[settings.typography.fontStack],
    "--lm-title-weight": String(settings.typography.titleWeight),
    "--lm-title-tracking": `${settings.typography.titleTracking}em`,
    "--lm-gap": `${settings.grid.gapPx}px`,
    "--lm-radius": `${settings.grid.cornerRadiusPx}px`,
    "--lm-caption-size": caption.size,
    "--lm-caption-opacity": caption.opacity,
  };
  return Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(";");
}

function escapeHtml(input: string): string {
  const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return input.replace(/[&<>"']/g, (c) => map[c]!);
}

function monogramFavicon(title: string, background: string, foreground: string): string {
  const letter = (title.trim()[0] ?? "?").toUpperCase();
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<rect width="64" height="64" rx="8" fill="${background}"/>` +
    `<text x="32" y="43" font-family="system-ui,sans-serif" font-size="32" fill="${foreground}" text-anchor="middle">${letter}</text>` +
    `</svg>`
  );
}

/** Same order/collision rules used both when writing downloads/ and when building the manifest, so names always match. */
function computeDownloadNames(gallery: Gallery): Map<string, string> {
  const used = new Set<string>();
  const names = new Map<string, string>();
  let order = 1;
  for (const item of gallery.media) {
    if (item.status !== "ok") continue;
    const cleaned = cleanFilename(item.source.replace(/^originals\//, ""));
    const name = downloadFilename(order, cleaned, used);
    used.add(name);
    names.set(item.id, name);
    order++;
  }
  return names;
}

function buildManifest(gallery: Gallery, settings: Settings, downloadNames: Map<string, string>) {
  const media = gallery.media
    .filter((item) => item.status === "ok")
    .map((item) => ({
      id: item.id,
      width: item.width,
      height: item.height,
      caption: item.caption ?? null,
      derivatives: {
        thumb: resolveWidths(item.width, DERIVATIVE_MATRIX.thumb.widths),
        grid: resolveWidths(item.width, DERIVATIVE_MATRIX.grid.widths),
        hero: resolveWidths(item.width, DERIVATIVE_MATRIX.hero.widths),
        light: resolveWidths(item.width, DERIVATIVE_MATRIX.light.widths),
      },
      downloadName: downloadNames.get(item.id) ?? null,
    }));

  return {
    galleryId: gallery.galleryId,
    slug: gallery.slug,
    title: gallery.title,
    defaultLocale: gallery.defaultLocale,
    layout: gallery.layout,
    visibility: gallery.visibility,
    showFilenameWhenNoCaption: gallery.showFilenameWhenNoCaption,
    settings,
    downloads: gallery.downloads,
    media,
  };
}

async function renderIndexHtml(
  gallery: Gallery,
  settings: Settings,
  manifest: unknown,
  ogImageRelPath: string | null,
): Promise<string> {
  const template = await readFile(TEMPLATE_PATH, "utf-8");
  const title = pick(gallery.title, gallery.defaultLocale, gallery.defaultLocale) ?? gallery.slug;
  const description = pick(settings.seo.description, gallery.defaultLocale, gallery.defaultLocale);
  const robots = gallery.visibility === "unlisted" ? "noindex, nofollow" : "index, follow";

  return template
    .replaceAll("%%LANG%%", gallery.defaultLocale)
    .replaceAll("%%TITLE%%", escapeHtml(title))
    .replace("%%DESCRIPTION%%", description ? `<meta name="description" content="${escapeHtml(description)}">` : "")
    .replace("%%ROBOTS%%", robots)
    .replace(
      "%%CANONICAL%%",
      settings.seo.canonicalUrl ? `<link rel="canonical" href="${escapeHtml(settings.seo.canonicalUrl)}">` : "",
    )
    .replace("%%OGIMAGE%%", ogImageRelPath ? `<meta property="og:image" content="./${ogImageRelPath}">` : "")
    .replace("%%CSSVARS%%", buildCssVars(settings))
    .replace("%%MANIFEST%%", JSON.stringify(manifest));
}

async function dirSize(dir: string): Promise<number> {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    total += entry.isDirectory() ? await dirSize(full) : (await stat(full)).size;
  }
  return total;
}

export function exportFolderName(gallery: Gallery): string {
  return gallery.visibility === "unlisted" && gallery.unlistedToken ? `${gallery.slug}-${gallery.unlistedToken}` : gallery.slug;
}

/** Validate -> incremental derivatives -> write dist/galleries/<slug>[-<token>]/ -> build report. */
export async function exportGallery(options: ExportOptions): Promise<BuildReport> {
  const start = Date.now();
  const gDir = galleryDir(options.slug);
  const gallery = await readGallery(options.slug);

  const validation = await validateGallery(gallery, gDir);
  if (validation.errors.length > 0) throw new ExportValidationError(validation.errors);
  const settings = validation.settings;

  const cacheDir = join(gDir, ".cache", "derivatives");
  const manifestPath = join(gDir, ".cache", "build-manifest.json");
  const pipelineResult = await runPipeline({
    gallery,
    galleryDir: gDir,
    cacheDir,
    manifestPath,
    onProgress: options.onProgress,
  });

  const distRoot = options.distRoot ?? DIST_GALLERIES_ROOT;
  const outDir = join(distRoot, exportFolderName(gallery));
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  const mediaOutDir = join(outDir, "media");
  await mkdir(mediaOutDir, { recursive: true });
  for (const filename of pipelineResult.neededFilenames) {
    await cp(join(cacheDir, filename), join(mediaOutDir, filename));
  }
  await sweepStale(mediaOutDir, pipelineResult.neededFilenames);

  const okMedia = gallery.media.filter((m) => m.status === "ok");
  const [ogSlide] = selectHeroSlides(okMedia.map((m) => ({ id: m.id, width: m.width, height: m.height, derivatives: { hero: [] } })));
  let ogImageRelPath: string | null = null;
  if (ogSlide) {
    const source = okMedia.find((m) => m.id === ogSlide.id)!.source;
    const filename = await generateOgImage({
      sourcePath: join(gDir, source),
      naturalWidth: ogSlide.width,
      backgroundColor: settings.colors.background,
      outDir: mediaOutDir,
    });
    ogImageRelPath = `media/${filename}`;
  }

  const assetsOutDir = join(outDir, "assets");
  await mkdir(assetsOutDir, { recursive: true });
  if (existsSync(VIEWER_ASSETS_DIR)) {
    await cp(VIEWER_ASSETS_DIR, assetsOutDir, { recursive: true });
  }

  if (settings.logo) {
    await mkdir(join(outDir, "assets-custom"), { recursive: true });
    const logoSource = join(gDir, settings.logo.file);
    if (existsSync(logoSource)) await cp(logoSource, join(outDir, settings.logo.file));
  }

  const downloadNames = computeDownloadNames(gallery);
  let zipBytes: number | null = null;
  if (gallery.downloads.enabled) {
    const downloadsDir = join(outDir, "downloads");
    await mkdir(downloadsDir, { recursive: true });
    for (const item of gallery.media) {
      if (item.status !== "ok") continue;
      const dlFilename = derivativeFilename(item.id, Math.min(3000, item.width), "jpeg");
      const outName = downloadNames.get(item.id)!;
      await cp(join(cacheDir, dlFilename), join(downloadsDir, outName));
    }
    if (gallery.downloads.zipEnabled) {
      zipBytes = await buildZip(downloadsDir, join(outDir, "download.zip"));
    }
  }

  await writeFile(
    join(outDir, "favicon.svg"),
    monogramFavicon(
      pick(gallery.title, gallery.defaultLocale, gallery.defaultLocale) ?? gallery.slug,
      settings.colors.background,
      settings.colors.foreground,
    ),
  );

  const manifest = buildManifest(gallery, settings, downloadNames);
  await writeFile(join(outDir, "index.html"), await renderIndexHtml(gallery, settings, manifest, ogImageRelPath));

  const report: BuildReport = {
    images: {
      total: pipelineResult.total,
      processed: pipelineResult.processed,
      fromCache: pipelineResult.fromCache,
      failed: pipelineResult.failed,
    },
    derivativesWritten: pipelineResult.derivativesWritten,
    staleRemoved: pipelineResult.staleRemoved,
    exportBytes: await dirSize(outDir),
    zipBytes,
    durationMs: Date.now() - start,
    warnings: validation.warnings,
  };

  await mkdir(join(gDir, ".cache"), { recursive: true });
  await writeFile(join(gDir, ".cache", "last-build.json"), `${JSON.stringify(report, null, 2)}\n`);

  return report;
}
