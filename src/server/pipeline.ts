import { join } from "node:path";
import sharp from "sharp";

/** Bump to force global regeneration of every derivative. */
export const PIPELINE_VERSION = 1;

export type DerivativeClass = "thumb" | "grid" | "hero" | "light" | "dl";
export type DerivativeFormat = "avif" | "webp" | "jpeg";

interface FormatQuality {
  format: DerivativeFormat;
  quality: number;
}

interface DerivativeClassSpec {
  widths: number[];
  formats: FormatQuality[];
}

/** Fixed derivative ladder from IMPLEMENTATION_PLAN.md §9. Quality is per-format (AVIF < WebP < JPEG). */
export const DERIVATIVE_MATRIX: Record<Exclude<DerivativeClass, "dl">, DerivativeClassSpec> = {
  thumb: { widths: [320], formats: [{ format: "webp", quality: 70 }] },
  grid: {
    widths: [480, 768, 1080],
    formats: [
      { format: "avif", quality: 55 },
      { format: "webp", quality: 72 },
      { format: "jpeg", quality: 78 },
    ],
  },
  hero: {
    widths: [1280, 1920, 2560],
    formats: [
      { format: "avif", quality: 50 },
      { format: "webp", quality: 68 },
      { format: "jpeg", quality: 75 },
    ],
  },
  light: {
    widths: [1600, 2048, 2560],
    formats: [
      { format: "avif", quality: 60 },
      { format: "webp", quality: 75 },
      { format: "jpeg", quality: 80 },
    ],
  },
};

const DL_QUALITY = 85;
const DL_MAX_WIDTH = 3000;

const EXTENSION: Record<DerivativeFormat, string> = { avif: "avif", webp: "webp", jpeg: "jpg" };

export function derivativeFilename(mediaId: string, width: number, format: DerivativeFormat): string {
  return `${mediaId}-w${width}.${EXTENSION[format]}`;
}

/** Never upscale: widths <= natural width, or exactly one natural-capped size if none fit. */
export function resolveWidths(naturalWidth: number, configured: number[]): number[] {
  const withinBounds = configured.filter((w) => w <= naturalWidth);
  return withinBounds.length > 0 ? withinBounds : [naturalWidth];
}

export interface GeneratedDerivative {
  class: DerivativeClass;
  width: number;
  format: DerivativeFormat;
  filename: string;
}

export interface GenerateDerivativesInput {
  sourcePath: string;
  mediaId: string;
  naturalWidth: number;
  backgroundColor: string;
  outDir: string;
  classes?: Array<Exclude<DerivativeClass, "dl">>;
}

const ALL_CLASSES: Array<Exclude<DerivativeClass, "dl">> = ["thumb", "grid", "hero", "light"];

/**
 * rotate() bakes EXIF orientation once (derivatives carry no orientation tag) -> sRGB ->
 * strip metadata (the default when withMetadata() is never called) -> flatten alpha onto the
 * gallery background -> resize (never upscale) -> encode. No sharpening.
 */
export async function generateDerivatives(input: GenerateDerivativesInput): Promise<GeneratedDerivative[]> {
  const base = sharp(input.sourcePath).rotate();

  // Classes can converge on the same (width, format) — e.g. hero and light both configure
  // w2560 at different qualities. Filenames only encode (mediaId, width, format), so dedupe
  // to one encode per filename, keeping the higher quality when classes disagree.
  const jobs = new Map<string, { class: DerivativeClass; width: number; format: DerivativeFormat; quality: number }>();
  for (const cls of input.classes ?? ALL_CLASSES) {
    const spec = DERIVATIVE_MATRIX[cls];
    const widths = resolveWidths(input.naturalWidth, spec.widths);
    for (const width of widths) {
      for (const fq of spec.formats) {
        const filename = derivativeFilename(input.mediaId, width, fq.format);
        const existing = jobs.get(filename);
        if (!existing || fq.quality > existing.quality) {
          jobs.set(filename, { class: cls, width, format: fq.format, quality: fq.quality });
        }
      }
    }
  }

  const results: GeneratedDerivative[] = [];
  for (const [filename, job] of jobs) {
    await encode(base.clone(), job.format, job.quality, job.width, input.backgroundColor, join(input.outDir, filename));
    results.push({ class: job.class, width: job.width, format: job.format, filename });
  }
  return results;
}

export interface GenerateDownloadInput {
  sourcePath: string;
  mediaId: string;
  naturalWidth: number;
  backgroundColor: string;
  outDir: string;
}

export async function generateDownloadDerivative(input: GenerateDownloadInput): Promise<GeneratedDerivative> {
  const width = Math.min(DL_MAX_WIDTH, input.naturalWidth);
  const filename = derivativeFilename(input.mediaId, width, "jpeg");
  await encode(
    sharp(input.sourcePath).rotate(),
    "jpeg",
    DL_QUALITY,
    width,
    input.backgroundColor,
    join(input.outDir, filename),
  );
  return { class: "dl", width, format: "jpeg", filename };
}

const OG_WIDTH = 1200;
const OG_QUALITY = 75;

export interface GenerateOgImageInput {
  sourcePath: string;
  naturalWidth: number;
  backgroundColor: string;
  outDir: string;
}

/** Open Graph image for the first hero slide: fixed filename media/og.jpg, 1200px wide. */
export async function generateOgImage(input: GenerateOgImageInput): Promise<string> {
  const width = Math.min(OG_WIDTH, input.naturalWidth);
  const filename = "og.jpg";
  await encode(sharp(input.sourcePath).rotate(), "jpeg", OG_QUALITY, width, input.backgroundColor, join(input.outDir, filename));
  return filename;
}

async function encode(
  pipeline: sharp.Sharp,
  format: DerivativeFormat,
  quality: number,
  width: number,
  backgroundColor: string,
  outPath: string,
): Promise<void> {
  let img = pipeline
    .toColourspace("srgb")
    .flatten({ background: backgroundColor })
    .resize({ width, fit: "inside", withoutEnlargement: true });
  img = format === "avif" ? img.avif({ quality }) : format === "webp" ? img.webp({ quality }) : img.jpeg({ quality });
  await img.toFile(outPath);
}
