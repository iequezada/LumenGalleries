import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { clampSettings, type Gallery, type Settings } from "../shared/schema.js";
import { probeBuffer } from "./importer.js";

function hexToRgb01(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb01(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const a = relativeLuminance(hexA);
  const b = relativeLuminance(hexB);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
  settings: Settings;
}

/** Every rule from IMPLEMENTATION_PLAN.md §7: errors block export, warnings do not. */
export async function validateGallery(gallery: Gallery, galleryDir: string): Promise<ValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (gallery.media.length === 0) errors.push("gallery has no media");

  const seenIds = new Set<string>();
  for (const item of gallery.media) {
    if (seenIds.has(item.id)) errors.push(`duplicate media id: ${item.id}`);
    seenIds.add(item.id);
    if (item.status === "missing") errors.push(`media ${item.id} (${item.source}) is missing on disk`);
    if (item.type === "video") errors.push(`media ${item.id}: video is not supported yet`);
    if (item.width < 480) warnings.push(`media ${item.id} is smaller than 480px wide; only a natural-size derivative will be generated`);
  }

  if (!gallery.title[gallery.defaultLocale]) {
    errors.push(`title is missing for defaultLocale "${gallery.defaultLocale}"`);
  }

  const { settings, warnings: clampWarnings } = clampSettings(gallery.settings);
  warnings.push(...clampWarnings);

  const contrast = contrastRatio(settings.colors.foreground, settings.colors.background);
  if (contrast < 4.5) {
    warnings.push(`foreground/background contrast is ${contrast.toFixed(2)}:1, below the recommended 4.5:1`);
  }

  for (const item of gallery.media) {
    if (item.status !== "ok") continue;
    const sourcePath = join(galleryDir, item.source);
    try {
      await probeBuffer(await readFile(sourcePath));
    } catch (err) {
      errors.push(`media ${item.id} source is unreadable or corrupt: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (settings.logo) {
    const logoPath = join(galleryDir, settings.logo.file);
    if (!existsSync(logoPath)) errors.push(`logo file not found: ${settings.logo.file}`);
  }

  return { errors, warnings, settings };
}
