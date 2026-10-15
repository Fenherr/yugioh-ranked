"use client";

import { createContext, use, useEffect, useMemo } from "react";
import { INTL_LOCALES, type Locale, LOCALE_COOKIE } from "./config";
import type { Messages } from "./messages/fr";
import { createTranslator } from "./translate";

type Translator = ReturnType<typeof createTranslator<Messages>> & { locale: Locale; intl: string };

const I18nContext = createContext<Translator | null>(null);

/**
 * Traducteur courant pour le code client hors composants (messages d'erreur dans des gestionnaires
 * d'événements) : défini par le fournisseur, une seule langue étant affichée à la fois dans le navigateur.
 */
const active: { current: Translator | null } = { current: null };

export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Messages; children: React.ReactNode }) {
  const value = useMemo(
    () => Object.assign(createTranslator(messages, locale), { locale, intl: INTL_LOCALES[locale] }),
    [locale, messages],
  );
  useEffect(() => {
    active.current = value;
  }, [value]);
  return <I18nContext value={value}>{children}</I18nContext>;
}

/** Traducteur des Client Components : `const t = useT(); t("play.title")`, `t.intl` pour les dates. */
export function useT(): Translator {
  const value = use(I18nContext);
  if (!value) throw new Error("useT() hors de <I18nProvider>");
  return value;
}

/** Traducteur hors composant (gestionnaires d'événements uniquement). */
export function translator(): Translator {
  if (!active.current) throw new Error("Traductions non chargées");
  return active.current;
}

/** Enregistre la langue choisie et recharge la page dans cette langue. */
export function switchLocale(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  window.location.reload();
}
