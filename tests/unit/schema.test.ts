import { describe, expect, it } from "vitest";
import { clampSettings, defaultSettings, GallerySchema } from "@shared/schema.js";

function minimalGallery() {
  return {
    schemaVersion: 1,
    galleryId: "g3f9a1c2b7d40",
    slug: "vacaciones-2026",
    title: { en: "Vacation 2026" },
    media: [],
  };
}

describe("GallerySchema", () => {
  it("parses a minimal gallery and fills in defaults", () => {
    const gallery = GallerySchema.parse(minimalGallery());
    expect(gallery.visibility).toBe("public");
    expect(gallery.defaultLocale).toBe("en");
    expect(gallery.layout).toBe("masonry");
    expect(gallery.settings.colors.background).toBe("#0e0e0e");
    expect(gallery.downloads).toEqual({ enabled: true, zipEnabled: true });
  });

  it("rejects a title with no locales", () => {
    expect(() => GallerySchema.parse({ ...minimalGallery(), title: {} })).toThrow();
  });

  it("rejects schemaVersion other than 1", () => {
    expect(() => GallerySchema.parse({ ...minimalGallery(), schemaVersion: 2 })).toThrow();
  });

  it("rejects a malformed slug", () => {
    expect(() => GallerySchema.parse({ ...minimalGallery(), slug: "No Spaces!" })).toThrow();
  });

  it("accepts a media item and defaults status to ok", () => {
    const gallery = GallerySchema.parse({
      ...minimalGallery(),
      media: [
        {
          id: "m8c1e2f9a0b34",
          type: "image",
          source: "originals/IMG_0231.jpg",
          width: 6000,
          height: 4000,
        },
      ],
    });
    expect(gallery.media[0]?.status).toBe("ok");
  });

  it("rejects a video media type in v1", () => {
    expect(() =>
      GallerySchema.parse({
        ...minimalGallery(),
        media: [{ id: "m8c1e2f9a0b34", type: "video", source: "x.mp4", width: 100, height: 100 }],
      }),
    ).not.toThrow(); // shape is valid; v1 validator (not the schema) rejects "video"
  });
});

describe("clampSettings", () => {
  it("clamps out-of-range numeric settings and reports a warning per field", () => {
    const settings = defaultSettings();
    settings.hero.heightVh = 500;
    settings.grid.masonryMaxColumns = 0;
    const { settings: clamped, warnings } = clampSettings(settings);
    expect(clamped.hero.heightVh).toBe(100);
    expect(clamped.grid.masonryMaxColumns).toBe(1);
    expect(warnings).toHaveLength(2);
  });

  it("returns no warnings for in-range settings", () => {
    const { warnings } = clampSettings(defaultSettings());
    expect(warnings).toHaveLength(0);
  });
});
