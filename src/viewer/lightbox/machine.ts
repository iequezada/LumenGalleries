import { pick, resolveAltText, t, type Locale } from "../../shared/i18n.js";
import { attachGestures } from "./gestures.js";
import { createFilmstrip } from "./filmstrip.js";
import { clampPan } from "./zoom.js";

// ---------- Pure state machine (unit-testable without a DOM) ----------

export type LightboxMode = "CLOSED" | "OPENING" | "VIEWING" | "SWIPING" | "ZOOMED" | "PANNING" | "CLOSING";

export interface LightboxState {
  mode: LightboxMode;
  index: number;
  total: number;
  scale: number;
  tx: number;
  ty: number;
  uiHidden: boolean;
  filmstripCollapsed: boolean;
  isFullscreen: boolean;
}

export function initialLightboxState(total: number): LightboxState {
  return {
    mode: "CLOSED",
    index: 0,
    total,
    scale: 1,
    tx: 0,
    ty: 0,
    uiHidden: false,
    filmstripCollapsed: false,
    isFullscreen: false,
  };
}

export type LightboxEvent =
  | { type: "ACTIVATE"; index: number }
  | { type: "OPEN_ANIMATION_END" }
  | { type: "NAVIGATE"; index: number }
  | { type: "SWIPE_START" }
  | { type: "SWIPE_END"; committed: boolean; direction: 1 | -1 }
  | { type: "ZOOM_TOGGLE" }
  | { type: "PINCH"; scale: number }
  | { type: "PAN_START" }
  | { type: "PAN_END" }
  | { type: "TAP_IMAGE" }
  | { type: "ESCAPE" }
  | { type: "BACK" }
  | { type: "CLOSE_ANIMATION_END" }
  | { type: "TOGGLE_FULLSCREEN" }
  | { type: "FULLSCREEN_CHANGED"; isFullscreen: boolean }
  | { type: "TOGGLE_FILMSTRIP" }
  | { type: "RESIZE" };

function clampIndex(index: number, total: number): number {
  return Math.min(Math.max(index, 0), Math.max(0, total - 1));
}

/** IMPLEMENTATION_PLAN.md §11 transition table. */
export function transition(state: LightboxState, event: LightboxEvent): LightboxState {
  switch (event.type) {
    case "ACTIVATE":
      if (state.mode !== "CLOSED") return state;
      return { ...state, mode: "OPENING", index: clampIndex(event.index, state.total), scale: 1, tx: 0, ty: 0, uiHidden: false };

    case "OPEN_ANIMATION_END":
      return state.mode === "OPENING" ? { ...state, mode: "VIEWING" } : state;

    case "NAVIGATE": {
      if (state.mode !== "VIEWING" && state.mode !== "SWIPING") return state;
      return { ...state, mode: "VIEWING", index: clampIndex(event.index, state.total), scale: 1, tx: 0, ty: 0 };
    }

    case "SWIPE_START":
      return state.mode === "VIEWING" && state.scale === 1 ? { ...state, mode: "SWIPING" } : state;

    case "SWIPE_END": {
      if (state.mode !== "SWIPING") return state;
      if (!event.committed) return { ...state, mode: "VIEWING" };
      return { ...state, mode: "VIEWING", index: clampIndex(state.index + event.direction, state.total), scale: 1, tx: 0, ty: 0 };
    }

    case "ZOOM_TOGGLE":
      if (state.mode === "VIEWING") return { ...state, mode: "ZOOMED", scale: 2.5 };
      if (state.mode === "ZOOMED" || state.mode === "PANNING") return { ...state, mode: "VIEWING", scale: 1, tx: 0, ty: 0 };
      return state;

    case "PINCH": {
      if (state.mode !== "VIEWING" && state.mode !== "ZOOMED" && state.mode !== "PANNING") return state;
      if (event.scale <= 1.05) return { ...state, mode: "VIEWING", scale: 1, tx: 0, ty: 0 };
      return { ...state, mode: "ZOOMED", scale: event.scale };
    }

    // swipe-nav is disabled whenever scale>1 — the only zoom/swipe conflict rule
    case "PAN_START":
      return state.mode === "ZOOMED" && state.scale > 1 ? { ...state, mode: "PANNING" } : state;

    case "PAN_END":
      return state.mode === "PANNING" ? { ...state, mode: "ZOOMED" } : state;

    case "TAP_IMAGE":
      return state.mode === "VIEWING" ? { ...state, uiHidden: !state.uiHidden } : state;

    case "ESCAPE":
    case "BACK":
      if (state.mode === "ZOOMED" || state.mode === "PANNING") return { ...state, mode: "VIEWING", scale: 1, tx: 0, ty: 0 };
      if (state.mode === "VIEWING" || state.mode === "OPENING" || state.mode === "SWIPING") return { ...state, mode: "CLOSING" };
      return state;

    case "CLOSE_ANIMATION_END":
      return state.mode === "CLOSING" ? initialLightboxState(state.total) : state;

    case "TOGGLE_FULLSCREEN":
      return state; // side-effect only; FULLSCREEN_CHANGED reflects the real outcome

    case "FULLSCREEN_CHANGED":
      return { ...state, isFullscreen: event.isFullscreen };

    case "TOGGLE_FILMSTRIP":
      return { ...state, filmstripCollapsed: !state.filmstripCollapsed };

    case "RESIZE":
      return state.mode === "ZOOMED" || state.mode === "PANNING" ? { ...state, tx: 0, ty: 0 } : state;

    default:
      return state;
  }
}

// ---------- DOM controller ----------

export interface LightboxMedia {
  id: string;
  width: number;
  height: number;
  caption: Partial<Record<Locale, string>> | null;
  downloadName: string | null;
  derivatives: { light: number[] };
}

export interface LightboxOptions {
  media: LightboxMedia[];
  locale: Locale;
  defaultLocale: Locale;
  showFilenameWhenNoCaption: boolean;
  downloadsEnabled: boolean;
  zipEnabled: boolean;
}

export interface LightboxController {
  open: (index: number, originEl?: HTMLElement | null) => void;
}

const LIGHT_FORMATS: Array<{ ext: string; mime: string }> = [
  { ext: "avif", mime: "image/avif" },
  { ext: "webp", mime: "image/webp" },
];

function iconButton(label: string, extraClass: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `lm-lb__btn ${extraClass}`;
  button.setAttribute("aria-label", label);
  return button;
}

export function createLightbox(options: LightboxOptions): LightboxController {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let state = initialLightboxState(options.media.length);
  let originEl: HTMLElement | null = null;
  let lastFocused: HTMLElement | null = null;
  let tooltipShown = false;

  const dialog = document.createElement("div");
  dialog.className = "lm-lb";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.tabIndex = -1;
  dialog.hidden = true;

  const stage = document.createElement("div");
  stage.className = "lm-lb__stage";
  const stageImg = document.createElement("img");
  stageImg.className = "lm-lb__image";
  stage.appendChild(stageImg);
  dialog.appendChild(stage);

  const liveRegion = document.createElement("div");
  liveRegion.className = "lm-lb__live";
  liveRegion.setAttribute("aria-live", "polite");
  dialog.appendChild(liveRegion);

  const captionEl = document.createElement("div");
  captionEl.className = "lm-lb__caption";
  dialog.appendChild(captionEl);

  const tooltip = document.createElement("div");
  tooltip.className = "lm-lb__tooltip";
  tooltip.textContent = t(options.locale, "lightbox.tapToShowControls");
  dialog.appendChild(tooltip);

  const closeButton = iconButton(t(options.locale, "lightbox.close"), "lm-lb__close");
  closeButton.textContent = "✕";
  closeButton.addEventListener("click", () => send({ type: "ESCAPE" }));
  dialog.appendChild(closeButton);

  const prevButton = iconButton(t(options.locale, "lightbox.prev"), "lm-lb__prev");
  prevButton.textContent = "‹";
  prevButton.addEventListener("click", () => go(-1));
  dialog.appendChild(prevButton);

  const nextButton = iconButton(t(options.locale, "lightbox.next"), "lm-lb__next");
  nextButton.textContent = "›";
  nextButton.addEventListener("click", () => go(1));
  dialog.appendChild(nextButton);

  let fullscreenButton: HTMLButtonElement | null = null;
  if (document.fullscreenEnabled) {
    fullscreenButton = iconButton(t(options.locale, "lightbox.fullscreenEnter"), "lm-lb__fullscreen");
    fullscreenButton.textContent = "⛶";
    fullscreenButton.addEventListener("click", () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void dialog.requestFullscreen();
    });
    dialog.appendChild(fullscreenButton);
  }

  let downloadLink: HTMLAnchorElement | null = null;
  if (options.downloadsEnabled) {
    downloadLink = document.createElement("a");
    downloadLink.className = "lm-lb__download";
    downloadLink.textContent = t(options.locale, "lightbox.download");
    downloadLink.setAttribute("download", "");
    downloadLink.addEventListener("click", () => announce(t(options.locale, "lightbox.downloadStarted")));
    dialog.appendChild(downloadLink);

    if (options.zipEnabled) {
      const zipLink = document.createElement("a");
      zipLink.className = "lm-lb__download-all";
      zipLink.href = "./download.zip";
      zipLink.textContent = t(options.locale, "lightbox.downloadAll");
      zipLink.setAttribute("download", "");
      dialog.appendChild(zipLink);
    }
  }

  const filmstripToggle = iconButton(t(options.locale, "lightbox.filmstripCollapse"), "lm-lb__filmstrip-toggle");
  filmstripToggle.textContent = "▾";
  filmstripToggle.addEventListener("click", () => send({ type: "TOGGLE_FILMSTRIP" }));
  dialog.appendChild(filmstripToggle);

  const filmstrip = createFilmstrip({
    media: options.media,
    locale: options.locale,
    onSelect: (index) => send({ type: "NAVIGATE", index }),
  });
  dialog.appendChild(filmstrip.element);

  document.body.appendChild(dialog);

  function announce(message: string): void {
    liveRegion.textContent = message;
  }

  function go(direction: 1 | -1): void {
    const index = state.index + direction;
    if (index >= 0 && index < options.media.length) send({ type: "NAVIGATE", index });
  }

  function applyPan(dx: number, dy: number): void {
    const rect = stage.getBoundingClientRect();
    const next = clampPan(state.tx + dx, state.ty + dy, state.scale, rect.width, rect.height);
    state = { ...state, tx: next.tx, ty: next.ty };
    renderTransform();
  }

  const detachGestures = attachGestures(stage, {
    getScale: () => state.scale,
    onSwipeMove: (dx) => {
      if (state.mode !== "SWIPING") send({ type: "SWIPE_START" });
      if (state.mode === "SWIPING" || state.scale === 1) stageImg.style.transform = `translateX(${dx}px)`;
    },
    onSwipeEnd: (dx, velocity) => {
      stageImg.style.transform = "";
      const committed = Math.abs(dx) > 48 || Math.abs(velocity) > 0.4;
      const direction: 1 | -1 = dx < 0 ? 1 : -1;
      const inRange = state.index + direction >= 0 && state.index + direction < options.media.length;
      send({ type: "SWIPE_END", committed: committed && inRange, direction });
    },
    onPanMove: (dx, dy) => {
      if (state.mode !== "PANNING") send({ type: "PAN_START" });
      if (state.mode === "PANNING") applyPan(dx, dy);
    },
    onPanEnd: () => send({ type: "PAN_END" }),
    onPinch: (scale) => send({ type: "PINCH", scale }),
    onPinchEnd: (scale) => {
      if (scale <= 1.05) send({ type: "PINCH", scale: 1 });
    },
    onZoomToggle: () => send({ type: "ZOOM_TOGGLE" }),
    onTap: () => {
      send({ type: "TAP_IMAGE" });
      if (!tooltipShown && state.uiHidden) {
        tooltipShown = true;
        tooltip.classList.add("lm-lb__tooltip--visible");
        setTimeout(() => tooltip.classList.remove("lm-lb__tooltip--visible"), 2000);
      }
    },
  });

  function onKeydown(e: KeyboardEvent): void {
    if (state.mode === "CLOSED") return;
    // "restore is discoverable": same tap, any key, or mouse movement > 24px shows UI again
    if (state.uiHidden && e.key !== "Tab") send({ type: "TAP_IMAGE" });
    switch (e.key) {
      case "ArrowRight":
        go(1);
        break;
      case "ArrowLeft":
        go(-1);
        break;
      case "Home":
        send({ type: "NAVIGATE", index: 0 });
        break;
      case "End":
        send({ type: "NAVIGATE", index: options.media.length - 1 });
        break;
      case "Escape":
        send({ type: "ESCAPE" });
        break;
      case "+":
      case "=":
        send({ type: "ZOOM_TOGGLE" });
        break;
      case "f":
      case "F":
        fullscreenButton?.click();
        break;
      case "Tab":
        trapFocus(e);
        break;
    }
  }

  function trapFocus(e: KeyboardEvent): void {
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>("button, a[href]")).filter(
      (el) => !el.hidden && el.offsetParent !== null,
    );
    if (focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function onFullscreenChange(): void {
    send({ type: "FULLSCREEN_CHANGED", isFullscreen: document.fullscreenElement === dialog });
  }

  function onPopState(): void {
    if (state.mode !== "CLOSED") send({ type: "BACK" });
  }

  document.addEventListener("keydown", onKeydown);
  document.addEventListener("fullscreenchange", onFullscreenChange);
  window.addEventListener("popstate", onPopState);
  window.addEventListener("resize", () => send({ type: "RESIZE" }));

  function renderTransform(): void {
    stageImg.style.transform = `translate(${state.tx}px, ${state.ty}px) scale(${state.scale})`;
  }

  function renderSlide(): void {
    const media = options.media[state.index];
    if (!media) return;

    for (const format of LIGHT_FORMATS) {
      let source = stage.querySelector<HTMLSourceElement>(`source[data-format="${format.ext}"]`);
      if (!source) {
        source = document.createElement("source");
        source.dataset.format = format.ext;
        source.type = format.mime;
        stage.insertBefore(source, stageImg);
      }
      source.srcset = media.derivatives.light.map((w) => `./media/${media.id}-w${w}.${format.ext} ${w}w`).join(", ");
    }
    const maxWidth = Math.max(...media.derivatives.light);
    stageImg.src = `./media/${media.id}-w${maxWidth}.jpg`;
    stageImg.srcset = media.derivatives.light.map((w) => `./media/${media.id}-w${w}.jpg ${w}w`).join(", ");
    stageImg.alt = resolveAltText({
      caption: media.caption ?? undefined,
      showFilenameWhenNoCaption: options.showFilenameWhenNoCaption,
      index: state.index + 1,
      total: options.media.length,
      locale: options.locale,
      defaultLocale: options.defaultLocale,
    });
    stageImg.style.transform = "";

    captionEl.textContent = pick(media.caption ?? undefined, options.locale, options.defaultLocale) ?? "";
    dialog.setAttribute("aria-label", t(options.locale, "lightbox.dialogLabel", { n: state.index + 1, total: options.media.length }));

    if (downloadLink && media.downloadName) downloadLink.href = `./downloads/${media.downloadName}`;

    prevButton.disabled = state.index === 0;
    nextButton.disabled = state.index === options.media.length - 1;

    // replaceState (not pushState/location.hash=) so arrow/filmstrip navigation doesn't stack
    // history entries — only the initial open() push should be back-button-able
    history.replaceState(history.state, "", `#i=${media.id}`);
    announce(t(options.locale, "lightbox.navAnnounce", { n: state.index + 1, total: options.media.length }));
  }

  let renderedIndex = -1;
  function render(): void {
    dialog.classList.toggle("lm-lb--ui-hidden", state.uiHidden);
    dialog.classList.toggle("lm-lb--reduced-motion", reducedMotion);
    filmstrip.setActive(state.index);
    filmstrip.setCollapsed(state.filmstripCollapsed);
    filmstripToggle.setAttribute(
      "aria-label",
      t(options.locale, state.filmstripCollapsed ? "lightbox.filmstripExpand" : "lightbox.filmstripCollapse"),
    );
    if (fullscreenButton) {
      fullscreenButton.setAttribute(
        "aria-label",
        t(options.locale, state.isFullscreen ? "lightbox.fullscreenExit" : "lightbox.fullscreenEnter"),
      );
    }
    renderTransform();

    if (state.mode !== "CLOSED" && state.mode !== "CLOSING" && state.index !== renderedIndex) {
      renderedIndex = state.index;
      renderSlide();
    }

    switch (state.mode) {
      case "OPENING":
        dialog.hidden = false;
        document.body.style.overflow = "hidden";
        requestAnimationFrame(() => {
          dialog.classList.add("lm-lb--open");
          setTimeout(() => send({ type: "OPEN_ANIMATION_END" }), reducedMotion ? 0 : 150);
        });
        break;
      case "VIEWING":
      case "ZOOMED":
      case "PANNING":
      case "SWIPING":
        if (dialog.hidden) {
          dialog.hidden = false;
          document.body.style.overflow = "hidden";
        }
        dialog.classList.add("lm-lb--open");
        break;
      case "CLOSING":
        dialog.classList.remove("lm-lb--open");
        setTimeout(() => send({ type: "CLOSE_ANIMATION_END" }), reducedMotion ? 0 : 150);
        break;
      case "CLOSED":
        dialog.hidden = true;
        document.body.style.overflow = "";
        if (location.hash.startsWith("#i=")) history.back();
        // prefer the invoking thumbnail (spec: "focus returns to invoking thumbnail"); some
        // browsers (WebKit) don't focus a <button> on click, so lastFocused alone isn't reliable
        (originEl ?? lastFocused)?.focus();
        break;
    }
  }

  function send(event: LightboxEvent): void {
    state = transition(state, event);
    render();
  }

  void detachGestures; // kept alive for the page's lifetime; the lightbox is never unmounted in v1

  return {
    open(index, el) {
      if (state.mode !== "CLOSED") return;
      lastFocused = document.activeElement as HTMLElement | null;
      originEl = el ?? null;
      history.pushState({ lumenLightbox: true }, "", `#i=${options.media[index]?.id ?? ""}`);
      send({ type: "ACTIVATE", index });
      requestAnimationFrame(() => dialog.focus());
    },
  };
}
