import { t, type Locale } from "../../shared/i18n.js";

export interface FilmstripMedia {
  id: string;
}

export interface FilmstripOptions {
  media: FilmstripMedia[];
  locale: Locale;
  onSelect: (index: number) => void;
}

export interface FilmstripHandle {
  element: HTMLElement;
  setActive: (index: number) => void;
  setCollapsed: (collapsed: boolean) => void;
}

export function createFilmstrip(options: FilmstripOptions): FilmstripHandle {
  const nav = document.createElement("div");
  nav.className = "lm-filmstrip";

  const track = document.createElement("div");
  track.className = "lm-filmstrip__track";
  nav.appendChild(track);

  const buttons: HTMLButtonElement[] = options.media.map((m, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lm-filmstrip__thumb";
    button.setAttribute(
      "aria-label",
      t(options.locale, "lightbox.filmstripThumbLabel", { n: i + 1, total: options.media.length }),
    );
    const img = document.createElement("img");
    img.src = `./media/${m.id}-w320.webp`;
    img.loading = "lazy";
    img.decoding = "async";
    img.alt = "";
    button.appendChild(img);
    button.addEventListener("click", () => options.onSelect(i));
    track.appendChild(button);
    return button;
  });

  return {
    element: nav,
    setActive: (index) => {
      buttons.forEach((button, i) => {
        const active = i === index;
        button.classList.toggle("lm-filmstrip__thumb--active", active);
        if (active) {
          button.setAttribute("aria-current", "true");
          button.scrollIntoView({ inline: "center", block: "nearest" });
        } else {
          button.removeAttribute("aria-current");
        }
      });
    },
    setCollapsed: (collapsed) => {
      nav.classList.toggle("lm-filmstrip--collapsed", collapsed);
    },
  };
}
