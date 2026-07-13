import { pick, t, type Locale } from "../shared/i18n.js";
import type { Settings } from "../shared/schema.js";

export interface HeroMedia {
  id: string;
  width: number;
  height: number;
  derivatives: { hero: number[] };
}

export interface HeroOptions {
  media: HeroMedia[];
  title: Partial<Record<Locale, string>>;
  settings: Settings;
  locale: Locale;
  defaultLocale: Locale;
  onScrollCallout: () => void;
}

const HERO_FORMATS: Array<{ ext: string; mime: string }> = [
  { ext: "avif", mime: "image/avif" },
  { ext: "webp", mime: "image/webp" },
];

const aspectRatio = (m: HeroMedia): number => m.width / m.height;

/** Deterministic: same gallery order + dimensions always produce the same slide selection. */
export function selectHeroSlides(media: HeroMedia[]): HeroMedia[] {
  let candidates = media.filter((m) => m.width >= 1280 && aspectRatio(m) >= 1.1 && aspectRatio(m) <= 2.4);
  if (candidates.length < 3) {
    candidates = media.filter((m) => m.width >= 1280 && aspectRatio(m) >= 0.8 && aspectRatio(m) <= 2.4);
  }

  const seen = new Set<string>();
  const deduped = candidates.filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });

  const count = Math.min(5, deduped.length);
  if (count === 0) return [];
  if (count === 1) return [deduped[0]!];

  const slides: HeroMedia[] = [];
  for (let k = 0; k < count; k++) {
    const idx = Math.round((k * (deduped.length - 1)) / (count - 1));
    slides.push(deduped[idx]!);
  }
  return slides;
}

export function renderHero(container: HTMLElement, options: HeroOptions): void {
  const settings = options.settings;
  const reducedMotion =
    window.matchMedia("(prefers-reduced-motion: reduce)").matches || settings.animationSpeed === "reduced";
  const slides = selectHeroSlides(options.media);

  const section = document.createElement("section");
  section.className = "lm-hero";
  section.style.height = `min(${settings.hero.heightVh}vh, 100svh)`;

  if (slides.length > 0) {
    const stage = document.createElement("div");
    stage.className = "lm-hero__stage";
    slides.forEach((slide, i) => {
      const picture = buildHeroPicture(slide, i === 0);
      picture.classList.add("lm-hero__slide");
      if (i === 0) picture.classList.add("lm-hero__slide--active");
      if (reducedMotion) picture.classList.add("lm-hero__slide--static");
      stage.appendChild(picture);
    });
    section.appendChild(stage);

    if (slides.length > 1) {
      // preload one slide ahead of what's currently shown; nothing beyond that is ever eagerly fetched
      loadSlide(stage.querySelectorAll<HTMLPictureElement>(".lm-hero__slide")[1]!);
      startRotation(stage, slides.length, settings.hero.intervalMs, settings.hero.transition);
    }
  }

  const scrim = document.createElement("div");
  scrim.className = "lm-hero__scrim";
  section.appendChild(scrim);

  if (settings.logo) {
    const logoEl = document.createElement(settings.logo.href ? "a" : "div");
    logoEl.className = "lm-hero__logo";
    if (settings.logo.href) (logoEl as HTMLAnchorElement).href = settings.logo.href;
    const img = document.createElement("img");
    img.src = `./${settings.logo.file}`;
    img.alt = pick(settings.logo.alt, options.locale, options.defaultLocale) ?? "";
    // "a missing logo simply doesn't render" — onerror removes it rather than showing a broken icon
    img.addEventListener("error", () => logoEl.remove());
    logoEl.appendChild(img);
    section.appendChild(logoEl);
  }

  if (settings.nav.backLink) {
    const link = document.createElement("a");
    link.className = "lm-hero__backlink";
    link.href = settings.nav.backLink.href;
    link.textContent =
      pick(settings.nav.backLink.label, options.locale, options.defaultLocale) ?? t(options.locale, "nav.backToSite");
    section.appendChild(link);
  }

  const heading = document.createElement("h1");
  heading.className = "lm-hero__title";
  heading.textContent = pick(options.title, options.locale, options.defaultLocale) ?? "";
  section.appendChild(heading);

  if (settings.hero.showScrollCallout) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lm-hero__callout";
    button.textContent = t(options.locale, "hero.scrollCallout");
    button.addEventListener("click", options.onScrollCallout);
    section.appendChild(button);
  }

  container.appendChild(section);
}

function buildSrcset(slide: HeroMedia, ext: string): string {
  return slide.derivatives.hero.map((w) => `./media/${slide.id}-w${w}.${ext} ${w}w`).join(", ");
}

/** eager (first slide, LCP): real src/srcset immediately. Others: parked in data-* until loadSlide() runs. */
function buildHeroPicture(slide: HeroMedia, eager: boolean): HTMLPictureElement {
  const picture = document.createElement("picture");
  for (const format of HERO_FORMATS) {
    const source = document.createElement("source");
    source.type = format.mime;
    if (eager) source.srcset = buildSrcset(slide, format.ext);
    else source.dataset.srcset = buildSrcset(slide, format.ext);
    picture.appendChild(source);
  }

  const img = document.createElement("img");
  img.sizes = "100vw";
  img.alt = "";
  img.setAttribute("aria-hidden", "true");
  const fullSrc = `./media/${slide.id}-w${Math.max(...slide.derivatives.hero)}.jpg`;
  if (eager) {
    img.src = fullSrc;
    img.srcset = buildSrcset(slide, "jpg");
    img.loading = "eager";
    img.setAttribute("fetchpriority", "high");
  } else {
    img.dataset.src = fullSrc;
    img.dataset.srcset = buildSrcset(slide, "jpg");
    img.loading = "lazy";
  }
  picture.appendChild(img);
  return picture;
}

/** Promotes a parked (data-src/data-srcset) slide to a real, browser-fetched image. */
function loadSlide(picture: HTMLPictureElement): void {
  const img = picture.querySelector("img");
  if (img?.dataset.src) {
    img.src = img.dataset.src;
    img.srcset = img.dataset.srcset ?? "";
    delete img.dataset.src;
    delete img.dataset.srcset;
  }
  for (const source of picture.querySelectorAll<HTMLSourceElement>("source")) {
    if (source.dataset.srcset) {
      source.srcset = source.dataset.srcset;
      delete source.dataset.srcset;
    }
  }
}

/**
 * Rotation pauses on document.hidden. Crossfade/kenburns durations (and whether kenburns pans
 * at all) come from CSS via lm-hero__stage--<transition> / lm-hero__slide--static; reduced
 * motion still rotates slides, just with an instant (zero-duration) swap instead of animating.
 */
function startRotation(
  stage: HTMLElement,
  count: number,
  intervalMs: number,
  transition: Settings["hero"]["transition"],
): void {
  stage.classList.add(`lm-hero__stage--${transition}`);
  let active = 0;
  setInterval(() => {
    if (document.hidden) return;
    const slides = stage.querySelectorAll<HTMLPictureElement>(".lm-hero__slide");
    slides[active]?.classList.remove("lm-hero__slide--active");
    active = (active + 1) % count;
    slides[active]?.classList.add("lm-hero__slide--active");
    const nextUp = slides[(active + 1) % count];
    if (nextUp) loadSlide(nextUp);
  }, intervalMs);
}
