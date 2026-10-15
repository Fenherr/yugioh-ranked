import "server-only";
import { cookies } from "next/headers";
import { lang } from "next/root-params";
import { DEFAULT_LOCALE, INTL_LOCALES, isLocale, LOCALE_COOKIE, type Locale } from "./config";
import { MESSAGES } from "./messages";
import { createTranslator } from "./translate";

/** Langue de la page en cours de rendu (segment racine `[lang]`, fixé par le proxy). */
export async function getLocale(): Promise<Locale> {
  const value = await lang();
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** Traducteur des Server Components. */
export async function getT() {
  const locale = await getLocale();
  return Object.assign(createTranslator(MESSAGES[locale], locale), { locale, intl: INTL_LOCALES[locale] });
}

/**
 * Traducteur des Server Actions (qui n'ont pas accès aux paramètres de route) : langue lue dans le cookie,
 * comme le fait le proxy, sinon la langue par défaut.
 */
export async function getActionT() {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(value) ? value : DEFAULT_LOCALE;
  return Object.assign(createTranslator(MESSAGES[locale], locale), { locale, intl: INTL_LOCALES[locale] });
}
