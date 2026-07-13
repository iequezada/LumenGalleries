import { describe, expect, it } from "vitest";
import { pick, resolveAltText, resolveLocale, t } from "@shared/i18n.js";

describe("resolveLocale", () => {
  it("prefers the URL param when valid", () => {
    expect(resolveLocale("es", ["en-US"], "en")).toBe("es");
  });

  it("ignores an invalid URL param and falls through", () => {
    expect(resolveLocale("fr", ["es-MX", "en-US"], "en")).toBe("es");
  });

  it("falls back to navigator languages", () => {
    expect(resolveLocale(null, ["fr-FR", "es-ES"], "en")).toBe("es");
  });

  it("falls back to gallery default, then en", () => {
    expect(resolveLocale(null, ["fr-FR"], "es")).toBe("es");
    expect(resolveLocale(null, [], "en")).toBe("en");
  });
});

describe("pick", () => {
  it("prefers the requested locale", () => {
    expect(pick({ en: "Hello", es: "Hola" }, "es", "en")).toBe("Hola");
  });

  it("falls back to the default locale", () => {
    expect(pick({ en: "Hello" }, "es", "en")).toBe("Hello");
  });

  it("falls back to the first defined locale", () => {
    expect(pick({ es: "Hola" }, "en", "en")).toBe("Hola");
  });

  it("returns undefined for an empty/undefined map", () => {
    expect(pick(undefined, "en", "en")).toBeUndefined();
    expect(pick({}, "en", "en")).toBeUndefined();
  });
});

describe("t", () => {
  it("substitutes variables and formats numbers per locale", () => {
    expect(t("en", "lightbox.counter", { n: 3, total: 12 })).toBe("3 of 12");
    expect(t("es", "lightbox.counter", { n: 3, total: 12 })).toBe("3 de 12");
  });
});

describe("resolveAltText", () => {
  const base = { showFilenameWhenNoCaption: false, index: 2, total: 5, locale: "en" as const, defaultLocale: "en" as const };

  it("uses the caption when present", () => {
    expect(resolveAltText({ ...base, caption: { en: "Sunset" } })).toBe("Sunset");
  });

  it("falls back to cleaned filename when enabled and no caption", () => {
    expect(
      resolveAltText({ ...base, showFilenameWhenNoCaption: true, cleanedFilename: "IMG 0231" }),
    ).toBe("IMG 0231");
  });

  it("falls back to the localized photograph counter", () => {
    expect(resolveAltText(base)).toBe("Photograph 2 of 5");
  });
});
