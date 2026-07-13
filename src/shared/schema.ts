import { z } from "zod";
import { GALLERY_ID_REGEX, MEDIA_ID_REGEX, SLUG_REGEX, UNLISTED_TOKEN_REGEX } from "./ids.js";
import { LOCALES } from "./i18n.js";

const localizedRequired = z
  .record(z.enum(LOCALES), z.string())
  .refine((v) => Object.keys(v).length > 0, { message: "at least one locale is required" });

const localizedOptional = z.record(z.enum(LOCALES), z.string()).optional();

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "expected a 6-digit hex color");

const logoSchema = z.object({
  file: z.string(),
  alt: localizedRequired,
  href: z.string().url().nullable().default(null),
});

const backLinkSchema = z.object({
  href: z.string().url(),
  label: localizedRequired,
});

export const SettingsSchema = z.object({
  colors: z
    .object({ background: hexColor, foreground: hexColor, accent: hexColor })
    .default({ background: "#0e0e0e", foreground: "#f4f4f2", accent: "#f4f4f2" }),
  typography: z
    .object({
      fontStack: z.enum(["system", "serif", "mono"]).default("system"),
      titleWeight: z.number().default(300),
      titleTracking: z.number().default(0.08),
    })
    .default({}),
  grid: z
    .object({
      gapPx: z.number().default(6),
      cornerRadiusPx: z.number().default(0),
      masonryTargetColumnPx: z.number().default(340),
      masonryMaxColumns: z.number().default(5),
      justifiedRowHeightPx: z.number().default(320),
    })
    .default({}),
  hero: z
    .object({
      heightVh: z.number().default(100),
      transition: z.enum(["crossfade", "kenburns"]).default("kenburns"),
      intervalMs: z.number().default(6000),
      showScrollCallout: z.boolean().default(true),
    })
    .default({}),
  captions: z.object({ style: z.enum(["subtle", "prominent"]).default("subtle") }).default({}),
  animationSpeed: z.enum(["reduced", "normal"]).default("normal"),
  logo: logoSchema.nullable().default(null),
  nav: z.object({ backLink: backLinkSchema.nullable().default(null) }).default({}),
  seo: z
    .object({
      description: localizedOptional,
      canonicalUrl: z.string().url().nullable().default(null),
    })
    .default({}),
});

export type Settings = z.infer<typeof SettingsSchema>;

/** [path, min, max] for settings clamped (with a warning) rather than rejected. */
export const SETTINGS_CLAMPS = [
  ["typography.titleWeight", 200, 700],
  ["typography.titleTracking", 0, 0.2],
  ["grid.gapPx", 0, 32],
  ["grid.cornerRadiusPx", 0, 24],
  ["grid.masonryTargetColumnPx", 220, 560],
  ["grid.masonryMaxColumns", 1, 6],
  ["grid.justifiedRowHeightPx", 160, 480],
  ["hero.heightVh", 40, 100],
  ["hero.intervalMs", 3000, 15000],
] as const satisfies readonly [string, number, number][];

/** Clamps out-of-range numeric settings in place (returns a new object) and reports a warning per clamp. */
export function clampSettings(settings: Settings): { settings: Settings; warnings: string[] } {
  const warnings: string[] = [];
  const clamped: Settings = structuredClone(settings);
  for (const [path, min, max] of SETTINGS_CLAMPS) {
    const [group, key] = path.split(".") as [keyof Settings, string];
    const section = clamped[group] as unknown as Record<string, number>;
    const value = section[key]!;
    if (value < min || value > max) {
      const next = Math.min(max, Math.max(min, value));
      warnings.push(`${path} (${value}) out of range [${min}, ${max}]; clamped to ${next}`);
      section[key] = next;
    }
  }
  return { settings: clamped, warnings };
}

export const MediaItemSchema = z.object({
  id: z.string().regex(MEDIA_ID_REGEX),
  type: z.enum(["image", "video"]),
  source: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  caption: localizedOptional,
  status: z.enum(["ok", "missing"]).default("ok"),
});

export type MediaItem = z.infer<typeof MediaItemSchema>;

export const GallerySchema = z.object({
  schemaVersion: z.literal(1),
  galleryId: z.string().regex(GALLERY_ID_REGEX),
  slug: z.string().regex(SLUG_REGEX),
  title: localizedRequired,
  visibility: z.enum(["public", "unlisted"]).default("public"),
  unlistedToken: z.string().regex(UNLISTED_TOKEN_REGEX).nullable().default(null),
  defaultLocale: z.enum(LOCALES).default("en"),
  showFilenameWhenNoCaption: z.boolean().default(false),
  layout: z.enum(["masonry", "justified"]).default("masonry"),
  settings: SettingsSchema.default({}),
  downloads: z.object({ enabled: z.boolean().default(true), zipEnabled: z.boolean().default(true) }).default({}),
  media: z.array(MediaItemSchema).default([]),
});

export type Gallery = z.infer<typeof GallerySchema>;

export function defaultSettings(): Settings {
  return SettingsSchema.parse({});
}
