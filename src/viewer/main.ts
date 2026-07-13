import "./viewer.css";
import { renderGrid, type GridMedia } from "./grid.js";
import { renderHero, type HeroMedia } from "./hero.js";
import { currentLocale } from "./i18n-runtime.js";
import { LOCALES, t, type Locale } from "../shared/i18n.js";
import type { Settings } from "../shared/schema.js";
import type { LightboxController, LightboxMedia } from "./lightbox/machine.js";

function renderLocaleSwitcher(current: Locale): void {
  const nav = document.createElement("nav");
  nav.className = "lm-locale-switcher";
  for (const loc of LOCALES) {
    const link = document.createElement("a");
    const url = new URL(location.href);
    url.searchParams.set("lang", loc);
    link.href = url.toString();
    link.textContent = t(current, loc === "en" ? "locale.switchToEnglish" : "locale.switchToSpanish");
    if (loc === current) link.setAttribute("aria-current", "true");
    nav.appendChild(link);
  }
  document.body.appendChild(nav);
}

interface ManifestMedia {
  id: string;
  width: number;
  height: number;
  caption: Partial<Record<Locale, string>> | null;
  derivatives: { thumb: number[]; grid: number[]; hero: number[]; light: number[] };
  downloadName: string | null;
}

interface GalleryManifest {
  galleryId: string;
  slug: string;
  title: Partial<Record<Locale, string>>;
  defaultLocale: Locale;
  layout: "masonry" | "justified";
  visibility: "public" | "unlisted";
  showFilenameWhenNoCaption: boolean;
  settings: Settings;
  downloads: { enabled: boolean; zipEnabled: boolean };
  media: ManifestMedia[];
}

function readManifest(): GalleryManifest {
  const el = document.getElementById("gallery-manifest");
  if (!el?.textContent) throw new Error("gallery manifest not found");
  return JSON.parse(el.textContent) as GalleryManifest;
}

function boot(): void {
  const manifest = readManifest();
  const locale = currentLocale(manifest.defaultLocale);
  document.documentElement.lang = locale;

  const app = document.getElementById("app");
  if (!app) return;
  app.innerHTML = "";

  renderLocaleSwitcher(locale);

  const heroMedia: HeroMedia[] = manifest.media.map((m) => ({
    id: m.id,
    width: m.width,
    height: m.height,
    derivatives: { hero: m.derivatives.hero },
  }));
  renderHero(app, {
    media: heroMedia,
    title: manifest.title,
    settings: manifest.settings,
    locale,
    defaultLocale: manifest.defaultLocale,
    onScrollCallout: () => {
      grid.list?.scrollIntoView({ behavior: manifest.settings.animationSpeed === "reduced" ? "auto" : "smooth" });
      grid.focusFirst();
    },
  });

  const gridContainer = document.createElement("div");
  gridContainer.className = "lm-grid-container";
  app.appendChild(gridContainer);

  const lightboxMedia: LightboxMedia[] = manifest.media.map((m) => ({
    id: m.id,
    width: m.width,
    height: m.height,
    caption: m.caption,
    downloadName: m.downloadName,
    derivatives: { light: m.derivatives.light },
  }));

  let lightboxPromise: Promise<LightboxController> | null = null;
  function loadLightbox(): Promise<LightboxController> {
    lightboxPromise ??= import("./lightbox/machine.js").then(({ createLightbox }) =>
      createLightbox({
        media: lightboxMedia,
        locale,
        defaultLocale: manifest.defaultLocale,
        showFilenameWhenNoCaption: manifest.showFilenameWhenNoCaption,
        downloadsEnabled: manifest.downloads.enabled,
        zipEnabled: manifest.downloads.zipEnabled,
      }),
    );
    return lightboxPromise;
  }
  // prefetch the lightbox chunk once the page is idle, without blocking first paint
  const prefetch = (): void => {
    loadLightbox().catch((err: unknown) => console.error("lumen: failed to prefetch lightbox", err));
  };
  if ("requestIdleCallback" in window) requestIdleCallback(prefetch);
  else setTimeout(prefetch, 2000);

  const gridMedia: GridMedia[] = manifest.media.map((m) => ({
    id: m.id,
    width: m.width,
    height: m.height,
    caption: m.caption,
    derivatives: { grid: m.derivatives.grid },
  }));
  const grid = renderGrid(gridContainer, {
    media: gridMedia,
    layout: manifest.layout,
    settings: manifest.settings,
    locale,
    defaultLocale: manifest.defaultLocale,
    showFilenameWhenNoCaption: manifest.showFilenameWhenNoCaption,
    onActivate: (index, button) => {
      loadLightbox()
        .then((lightbox) => lightbox.open(index, button))
        .catch((err: unknown) => console.error("lumen: failed to load lightbox", err));
    },
  });

  const deepLinkMatch = /^#i=(.+)$/.exec(location.hash);
  if (deepLinkMatch) {
    const index = manifest.media.findIndex((m) => m.id === deepLinkMatch[1]);
    if (index >= 0) {
      loadLightbox()
        .then((lightbox) => lightbox.open(index, null))
        .catch((err: unknown) => console.error("lumen: failed to load lightbox", err));
    }
  }
}

boot();
