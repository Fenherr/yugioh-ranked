// Langues de l'interface. Le français est la langue source (et celle des pages légales, qui font foi).

export const LOCALES = ["fr", "en", "de", "es", "it", "pt", "nl", "pl"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "fr";

/** Cookie du choix de langue (lu par le proxy, qui sert la page dans cette langue). */
export const LOCALE_COOKIE = "locale";

/** Nom de chaque langue dans cette langue (sélecteur). */
export const LOCALE_NAMES: Record<Locale, string> = {
  fr: "Français",
  en: "English",
  de: "Deutsch",
  es: "Español",
  it: "Italiano",
  pt: "Português",
  nl: "Nederlands",
  pl: "Polski",
};

/** Paramètres régionaux pour les dates et les nombres. */
export const INTL_LOCALES: Record<Locale, string> = {
  fr: "fr-FR",
  en: "en-GB",
  de: "de-DE",
  es: "es-ES",
  it: "it-IT",
  pt: "pt-PT",
  nl: "nl-NL",
  pl: "pl-PL",
};

export const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);

/** Langue préférée d'après l'en-tête Accept-Language (« de-CH,de;q=0.9,en;q=0.8 »). */
export function matchLocale(acceptLanguage: string | null | undefined): Locale {
  const ranked = (acceptLanguage ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.find((p) => p.trim().startsWith("q="));
      return { lang: tag.toLowerCase().split("-")[0], q: q ? Number(q.split("=")[1]) || 0 : 1 };
    })
    .filter((entry) => entry.lang)
    .sort((a, b) => b.q - a.q);
  return ranked.find((entry) => isLocale(entry.lang))?.lang as Locale | undefined ?? DEFAULT_LOCALE;
}
