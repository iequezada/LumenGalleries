import { computeJustified, type JustifiedItem } from "../shared/layout/justified.js";
import { computeMasonry, type MasonryItem } from "../shared/layout/masonry.js";
import { resolveAltText, t, type Locale } from "../shared/i18n.js";
import type { Settings } from "../shared/schema.js";

export interface GridMedia {
  id: string;
  width: number;
  height: number;
  caption: Partial<Record<Locale, string>> | null;
  derivatives: { grid: number[] };
}

export interface GridOptions {
  media: GridMedia[];
  layout: "masonry" | "justified";
  settings: Settings;
  locale: Locale;
  defaultLocale: Locale;
  showFilenameWhenNoCaption: boolean;
  onActivate: (index: number, button: HTMLButtonElement) => void;
}

const GRID_FORMATS: Array<{ ext: string; mime: string }> = [
  { ext: "avif", mime: "image/avif" },
  { ext: "webp", mime: "image/webp" },
];

export interface GridHandle {
  list: HTMLUListElement | null;
  focusFirst: () => void;
}

export function renderGrid(container: HTMLElement, options: GridOptions): GridHandle {
  container.innerHTML = "";

  if (options.media.length === 0) {
    const empty = document.createElement("p");
    empty.className = "lm-empty";
    empty.textContent = t(options.locale, "grid.empty");
    container.appendChild(empty);
    return { list: null, focusFirst: () => {} };
  }

  const list = document.createElement("ul");
  list.className = `lm-grid lm-grid--${options.layout}`;
  if (options.media.length === 1) list.classList.add("lm-grid--single");

  const items: HTMLLIElement[] = options.media.map((item, index) => {
    const li = document.createElement("li");
    li.className = "lm-grid__item";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lm-grid__button";
    button.appendChild(buildPicture(item, options, index));
    button.addEventListener("click", () => options.onActivate(index, button));
    li.appendChild(button);
    list.appendChild(li);
    return li;
  });

  container.appendChild(list);

  const relayout = (width: number): void => {
    if (options.layout === "masonry") applyMasonry(list, items, options, width);
    else applyJustified(list, items, options, width);
  };

  let lastWidth = 0;
  let rafHandle = 0;
  const observer = new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width ?? 0;
    if (Math.abs(width - lastWidth) < 8) return;
    lastWidth = width;
    cancelAnimationFrame(rafHandle);
    rafHandle = requestAnimationFrame(() => relayout(width));
  });
  observer.observe(list);
  relayout(list.clientWidth);

  return {
    list,
    focusFirst: () => items[0]?.querySelector("button")?.focus(),
  };
}

function buildPicture(item: GridMedia, options: GridOptions, index: number): HTMLPictureElement {
  const picture = document.createElement("picture");
  for (const format of GRID_FORMATS) {
    const source = document.createElement("source");
    source.type = format.mime;
    source.srcset = item.derivatives.grid.map((w) => `./media/${item.id}-w${w}.${format.ext} ${w}w`).join(", ");
    picture.appendChild(source);
  }

  const img = document.createElement("img");
  const maxWidth = Math.max(...item.derivatives.grid);
  img.src = `./media/${item.id}-w${maxWidth}.jpg`;
  img.srcset = item.derivatives.grid.map((w) => `./media/${item.id}-w${w}.jpg ${w}w`).join(", ");
  img.width = item.width;
  img.height = item.height;
  img.alt = resolveAltText({
    caption: item.caption ?? undefined,
    showFilenameWhenNoCaption: options.showFilenameWhenNoCaption,
    index: index + 1,
    total: options.media.length,
    locale: options.locale,
    defaultLocale: options.defaultLocale,
  });
  img.loading = index < 4 ? "eager" : "lazy";
  img.decoding = "async";
  img.addEventListener("error", () => {
    picture.classList.add("lm-grid__image--broken");
    img.alt = t(options.locale, "grid.brokenImage");
  });
  picture.appendChild(img);
  return picture;
}

function applyMasonry(list: HTMLUListElement, items: HTMLLIElement[], options: GridOptions, width: number): void {
  const masonryItems: MasonryItem[] = options.media.map((m) => ({ id: m.id, width: m.width, height: m.height }));
  const result = computeMasonry(masonryItems, width, options.settings.grid);
  list.style.display = "grid";
  list.style.gridTemplateColumns = `repeat(${result.columns}, 1fr)`;
  list.style.gridAutoRows = "8px";

  options.media.forEach((m, i) => {
    const li = items[i]!;
    li.style.gridRowEnd = `span ${result.spans.get(m.id)}`;
    const img = li.querySelector("img");
    if (img) img.sizes = `${Math.round(result.columnWidthPx)}px`;
  });
}

function applyJustified(list: HTMLUListElement, items: HTMLLIElement[], options: GridOptions, width: number): void {
  const justifiedItems: JustifiedItem[] = options.media.map((m) => ({ id: m.id, width: m.width, height: m.height }));
  const result = computeJustified(justifiedItems, width, options.settings.grid);
  list.style.display = "flex";
  list.style.flexWrap = "wrap";

  // Each row's box widths (+gaps) sum exactly to the container width by construction, so
  // flex-wrap naturally breaks at row boundaries without needing extra wrapper elements
  // (the <ul>'s <li> children stay flat, one <ul> in narrative order, per spec).
  let index = 0;
  for (const row of result.rows) {
    for (const box of row.boxes) {
      const li = items[index]!;
      li.style.flex = "0 0 auto";
      li.style.width = `${box.width}px`;
      li.style.height = `${box.height}px`;
      const img = li.querySelector("img");
      if (img) img.sizes = `${box.width}px`;
      index++;
    }
  }
}
