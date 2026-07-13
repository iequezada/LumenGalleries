import { describe, expect, it } from "vitest";
import {
  cleanFilename,
  dedupeId,
  downloadFilename,
  isValidSlug,
  mediaIdFromHash,
  MEDIA_ID_REGEX,
} from "@shared/ids.js";

describe("isValidSlug", () => {
  it("accepts lowercase alphanumeric + dashes, 3-60 chars", () => {
    expect(isValidSlug("vacaciones-2026")).toBe(true);
    expect(isValidSlug("ab")).toBe(false); // too short
    expect(isValidSlug("Has-Caps")).toBe(false);
    expect(isValidSlug("has_underscore")).toBe(false);
    expect(isValidSlug("a".repeat(61))).toBe(false);
  });
});

describe("mediaIdFromHash", () => {
  it("is deterministic and matches the id shape", () => {
    const bytes = new TextEncoder().encode("hello world");
    const id = mediaIdFromHash(bytes);
    expect(id).toMatch(MEDIA_ID_REGEX);
    expect(mediaIdFromHash(bytes)).toBe(id);
  });

  it("differs for different content", () => {
    const a = mediaIdFromHash(new TextEncoder().encode("a"));
    const b = mediaIdFromHash(new TextEncoder().encode("b"));
    expect(a).not.toBe(b);
  });
});

describe("dedupeId", () => {
  it("appends -2, -3 on collision", () => {
    const existing = new Set(["m000000000000", "m000000000000-2"]);
    expect(dedupeId("m111111111111", existing)).toBe("m111111111111");
    expect(dedupeId("m000000000000", existing)).toBe("m000000000000-3");
  });
});

describe("cleanFilename", () => {
  it("strips extension, separators, and collapses whitespace", () => {
    expect(cleanFilename("IMG_0231.jpg")).toBe("IMG 0231");
    expect(cleanFilename("día--de.muertos___señal.JPG")).toBe("día de muertos señal");
    expect(cleanFilename("  spaced  name .png")).toBe("spaced name");
  });
});

describe("downloadFilename", () => {
  it("formats NNN-name.jpg, lowercased with unsafe chars stripped", () => {
    expect(downloadFilename(1, "Atardecer en Holbox!", new Set())).toBe("001-atardecer-en-holbox.jpg");
  });

  it("appends -2 on collision", () => {
    const existing = new Set(["002-sunset.jpg"]);
    expect(downloadFilename(2, "Sunset", existing)).toBe("002-sunset-2.jpg");
  });
});
