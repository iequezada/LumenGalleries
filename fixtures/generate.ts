import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

export const FIXTURES_DIR = new URL("./generated/", import.meta.url).pathname;

async function solidJpeg(
  width: number,
  height: number,
  color: { r: number; g: number; b: number },
): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: color } }).jpeg({ quality: 90 }).toBuffer();
}

/** Deterministic sharp-generated fixtures per IMPLEMENTATION_PLAN.md §14. */
export async function generateFixtures(outDir: string = FIXTURES_DIR): Promise<void> {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, "nested-a"), { recursive: true });
  await mkdir(join(outDir, "nested-b"), { recursive: true });

  const portrait = await solidJpeg(2000, 3000, { r: 180, g: 60, b: 60 });
  await writeFile(join(outDir, "portrait.jpg"), portrait);

  const landscape = await solidJpeg(3000, 2000, { r: 60, g: 120, b: 180 });
  await writeFile(join(outDir, "landscape.jpg"), landscape);

  const square = await solidJpeg(1500, 1500, { r: 90, g: 160, b: 90 });
  await writeFile(join(outDir, "square.jpg"), square);

  const panorama = await solidJpeg(6000, 1500, { r: 200, g: 200, b: 90 });
  await writeFile(join(outDir, "panorama.jpg"), panorama);

  const tiny = await solidJpeg(200, 140, { r: 150, g: 90, b: 200 });
  await writeFile(join(outDir, "tiny.jpg"), tiny);

  await writeFile(join(outDir, "día-de-muertos-señal.jpg"), square);

  // duplicate basenames in nested import folders
  await writeFile(join(outDir, "nested-a", "photo.jpg"), landscape);
  await writeFile(join(outDir, "nested-b", "photo.jpg"), portrait);

  // truncated / corrupt JPEG
  await writeFile(join(outDir, "corrupt.jpg"), portrait.subarray(0, Math.floor(portrait.length / 3)));

  const png = await sharp({
    create: { width: 800, height: 600, channels: 4, background: { r: 20, g: 20, b: 20, alpha: 0.5 } },
  })
    .png()
    .toBuffer();
  await writeFile(join(outDir, "alpha.png"), png);

  // TIFF with a non-sRGB ICC profile + EXIF orientation 6
  // ponytail: embeds sharp's bundled "p3" profile as a stand-in for a real Adobe RGB 1998
  // profile (Node has no stdlib ICC source); upgrade to a bundled .icc file if a test ever
  // needs the exact Adobe RGB gamut rather than just "not sRGB".
  const tiff = await sharp({
    create: { width: 1200, height: 900, channels: 3, background: { r: 210, g: 140, b: 40 } },
  })
    .tiff()
    .withMetadata({ icc: "p3", orientation: 6 })
    .toBuffer();
  await writeFile(join(outDir, "icc-oriented.tiff"), tiff);
}

/** 100-image stress gallery for layout/perf/E2E tests. */
export async function generateStressGallery(
  outDir: string = join(FIXTURES_DIR, "stress"),
  count = 100,
): Promise<void> {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  const shapes: Array<[number, number]> = [
    [2000, 3000],
    [3000, 2000],
    [1500, 1500],
  ];
  for (let i = 0; i < count; i++) {
    const [w, h] = shapes[i % shapes.length]!;
    const hue = (i * 37) % 256;
    const buf = await solidJpeg(w, h, { r: hue, g: (hue + 85) % 256, b: (hue + 170) % 256 });
    await writeFile(join(outDir, `stress-${String(i + 1).padStart(3, "0")}.jpg`), buf);
  }
}
