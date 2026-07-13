import { resolveLocale, type Locale } from "../shared/i18n.js";

const STORAGE_KEY = "lumen:lang";

/** ?lang override (persisted to sessionStorage) -> stored value -> navigator.languages -> gallery default -> "en". */
export function currentLocale(galleryDefault: Locale): Locale {
  const urlParam = new URLSearchParams(location.search).get("lang");
  const stored = sessionStorage.getItem(STORAGE_KEY);
  const locale = resolveLocale(urlParam ?? stored, navigator.languages, galleryDefault);
  if (urlParam) sessionStorage.setItem(STORAGE_KEY, locale);
  return locale;
}
