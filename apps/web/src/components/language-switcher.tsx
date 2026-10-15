"use client";

import { Languages } from "lucide-react";
import { switchLocale, useT } from "@/i18n/client";
import { isLocale, LOCALE_NAMES, LOCALES } from "@/i18n/config";

/** Choix de la langue de l'interface (mémorisé dans un cookie). */
export function LanguageSwitcher({ className }: { className?: string }) {
  const t = useT();
  return (
    <label className={className ?? "flex items-center gap-1.5"}>
      <Languages className="size-3.5" aria-hidden />
      <span className="sr-only">{t("footer.language")}</span>
      <select
        value={t.locale}
        onChange={(event) => isLocale(event.target.value) && switchLocale(event.target.value)}
        aria-label={t("footer.language")}
        className="rounded-md border bg-background px-1.5 py-0.5 text-xs text-foreground"
      >
        {LOCALES.map((locale) => (
          <option key={locale} value={locale} lang={locale}>
            {LOCALE_NAMES[locale]}
          </option>
        ))}
      </select>
    </label>
  );
}
