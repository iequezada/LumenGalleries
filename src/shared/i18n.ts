export const LOCALES = ["en", "es"] as const;
export type Locale = (typeof LOCALES)[number];

function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/** map[locale] ?? map[defaultLocale] ?? map[firstDefined] */
export function pick<T>(
  map: Partial<Record<Locale, T>> | undefined,
  locale: Locale,
  defaultLocale: Locale,
): T | undefined {
  if (!map) return undefined;
  if (map[locale] !== undefined) return map[locale];
  if (map[defaultLocale] !== undefined) return map[defaultLocale];
  for (const l of LOCALES) {
    if (map[l] !== undefined) return map[l];
  }
  return undefined;
}

/** ?lang override -> first matching navigator.languages entry -> gallery default -> "en" */
export function resolveLocale(
  urlParam: string | null | undefined,
  navigatorLanguages: readonly string[],
  galleryDefault: Locale,
): Locale {
  if (urlParam && isLocale(urlParam)) return urlParam;
  for (const lang of navigatorLanguages) {
    const prefix = lang.slice(0, 2).toLowerCase();
    if (isLocale(prefix)) return prefix;
  }
  if (isLocale(galleryDefault)) return galleryDefault;
  return "en";
}

export const STRING_KEYS = [
  "grid.empty",
  "grid.photoAlt",
  "grid.brokenImage",
  "hero.scrollCallout",
  "lightbox.dialogLabel",
  "lightbox.close",
  "lightbox.next",
  "lightbox.prev",
  "lightbox.counter",
  "lightbox.navAnnounce",
  "lightbox.zoomToggle",
  "lightbox.fullscreenEnter",
  "lightbox.fullscreenExit",
  "lightbox.filmstripCollapse",
  "lightbox.filmstripExpand",
  "lightbox.filmstripThumbLabel",
  "lightbox.download",
  "lightbox.downloadAll",
  "lightbox.tapToShowControls",
  "lightbox.downloadStarted",
  "nav.backToSite",
  "locale.switchToEnglish",
  "locale.switchToSpanish",
  "unlisted.disclaimer",
  "studio.import.dropZone",
  "studio.import.error",
  "studio.reorder.saving",
  "studio.captions.en",
  "studio.captions.es",
  "studio.settings.title",
  "studio.settings.contrastWarning",
  "studio.build.validate",
  "studio.build.export",
  "studio.build.progress",
  "studio.build.report",
  "studio.preview.title",
  "studio.rescan.added",
  "studio.rescan.missing",
  "studio.media.removeEntry",
  "studio.media.missingBadge",
  "studio.gallery.create",
] as const;

export type StringKey = (typeof STRING_KEYS)[number];

export const STRINGS: Record<Locale, Record<StringKey, string>> = {
  en: {
    "grid.empty": "This gallery is empty",
    "grid.photoAlt": "Photograph {n} of {total}",
    "grid.brokenImage": "Image could not be loaded",
    "hero.scrollCallout": "Scroll to view gallery",
    "lightbox.dialogLabel": "Photo {n} of {total}",
    "lightbox.close": "Close",
    "lightbox.next": "Next photo",
    "lightbox.prev": "Previous photo",
    "lightbox.counter": "{n} of {total}",
    "lightbox.navAnnounce": "Photo {n} of {total}",
    "lightbox.zoomToggle": "Zoom",
    "lightbox.fullscreenEnter": "Enter fullscreen",
    "lightbox.fullscreenExit": "Exit fullscreen",
    "lightbox.filmstripCollapse": "Collapse filmstrip",
    "lightbox.filmstripExpand": "Expand filmstrip",
    "lightbox.filmstripThumbLabel": "Go to photo {n} of {total}",
    "lightbox.download": "Download",
    "lightbox.downloadAll": "Download all (ZIP)",
    "lightbox.tapToShowControls": "Tap to show controls",
    "lightbox.downloadStarted": "Download started",
    "nav.backToSite": "Back to site",
    "locale.switchToEnglish": "English",
    "locale.switchToSpanish": "Español",
    "unlisted.disclaimer": "Unlisted hides the link — it is not password protection. Anyone with the URL can view it.",
    "studio.import.dropZone": "Drop images here or click to add",
    "studio.import.error": "Some files could not be imported",
    "studio.reorder.saving": "Saving order…",
    "studio.captions.en": "English caption",
    "studio.captions.es": "Spanish caption",
    "studio.settings.title": "Settings",
    "studio.settings.contrastWarning": "Foreground/background contrast is below 4.5:1",
    "studio.build.validate": "Validate",
    "studio.build.export": "Export",
    "studio.build.progress": "Building…",
    "studio.build.report": "Build report",
    "studio.preview.title": "Preview",
    "studio.rescan.added": "Added",
    "studio.rescan.missing": "Missing",
    "studio.media.removeEntry": "Remove entry",
    "studio.media.missingBadge": "Missing file",
    "studio.gallery.create": "Create gallery",
  },
  es: {
    "grid.empty": "Esta galería está vacía",
    "grid.photoAlt": "Fotografía {n} de {total}",
    "grid.brokenImage": "No se pudo cargar la imagen",
    "hero.scrollCallout": "Desliza para ver la galería",
    "lightbox.dialogLabel": "Foto {n} de {total}",
    "lightbox.close": "Cerrar",
    "lightbox.next": "Foto siguiente",
    "lightbox.prev": "Foto anterior",
    "lightbox.counter": "{n} de {total}",
    "lightbox.navAnnounce": "Foto {n} de {total}",
    "lightbox.zoomToggle": "Zoom",
    "lightbox.fullscreenEnter": "Entrar en pantalla completa",
    "lightbox.fullscreenExit": "Salir de pantalla completa",
    "lightbox.filmstripCollapse": "Contraer tira de miniaturas",
    "lightbox.filmstripExpand": "Expandir tira de miniaturas",
    "lightbox.filmstripThumbLabel": "Ir a la foto {n} de {total}",
    "lightbox.download": "Descargar",
    "lightbox.downloadAll": "Descargar todo (ZIP)",
    "lightbox.tapToShowControls": "Toca para mostrar los controles",
    "lightbox.downloadStarted": "Descarga iniciada",
    "nav.backToSite": "Volver al sitio",
    "locale.switchToEnglish": "English",
    "locale.switchToSpanish": "Español",
    "unlisted.disclaimer": "No listada oculta el enlace — no es protección con contraseña. Cualquiera con la URL puede verla.",
    "studio.import.dropZone": "Arrastra imágenes aquí o haz clic para añadir",
    "studio.import.error": "Algunos archivos no se pudieron importar",
    "studio.reorder.saving": "Guardando orden…",
    "studio.captions.en": "Título en inglés",
    "studio.captions.es": "Título en español",
    "studio.settings.title": "Ajustes",
    "studio.settings.contrastWarning": "El contraste entre primer plano y fondo es menor a 4.5:1",
    "studio.build.validate": "Validar",
    "studio.build.export": "Exportar",
    "studio.build.progress": "Generando…",
    "studio.build.report": "Reporte de compilación",
    "studio.preview.title": "Vista previa",
    "studio.rescan.added": "Añadidas",
    "studio.rescan.missing": "Faltantes",
    "studio.media.removeEntry": "Eliminar entrada",
    "studio.media.missingBadge": "Archivo faltante",
    "studio.gallery.create": "Crear galería",
  },
};

export function t(locale: Locale, key: StringKey, vars?: Record<string, number | string>): string {
  const template = STRINGS[locale][key] ?? STRINGS.en[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = vars[name];
    if (typeof value === "number") return new Intl.NumberFormat(locale).format(value);
    return value === undefined ? "" : String(value);
  });
}

export interface AltTextInput {
  caption?: Partial<Record<Locale, string>>;
  cleanedFilename?: string;
  showFilenameWhenNoCaption: boolean;
  index: number;
  total: number;
  locale: Locale;
  defaultLocale: Locale;
}

/** caption via pick() -> cleaned filename (if enabled) -> localized "Photograph n of total" */
export function resolveAltText(input: AltTextInput): string {
  const caption = pick(input.caption, input.locale, input.defaultLocale);
  if (caption) return caption;
  if (input.showFilenameWhenNoCaption && input.cleanedFilename) return input.cleanedFilename;
  return t(input.locale, "grid.photoAlt", { n: input.index, total: input.total });
}
