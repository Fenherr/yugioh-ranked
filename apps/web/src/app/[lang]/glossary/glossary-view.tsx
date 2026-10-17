"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { type GlossaryCategory, MTG_GLOSSARY } from "@/data/mtg-glossary";
import { useT } from "@/i18n/client";

const CATEGORIES: GlossaryCategory[] = ["EVERGREEN", "ACTIONS", "MECHANICS", "CONCEPTS", "COMMANDER"];
const normalize = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

/** Liste des mots-clés par catégorie, avec recherche (nom français, anglais ou définition). */
export function GlossaryView() {
  const t = useT();
  const [query, setQuery] = useState("");
  const needle = normalize(query.trim());
  // Définitions rédigées en français et en anglais : l'anglais sert pour les autres langues de l'interface.
  const lang = t.locale === "fr" ? "fr" : "en";

  return (
    <div className="flex flex-col gap-6">
      <label className="flex items-center gap-2 rounded-md border bg-background px-2">
        <Search className="size-4 text-muted-foreground" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("glossary.search")}
          aria-label={t("glossary.search")}
          className="h-9 flex-1 bg-transparent text-sm outline-none"
        />
      </label>
      {lang === "en" && t.locale !== "en" && <p className="text-xs text-muted-foreground">{t("glossary.englishNote")}</p>}
      {CATEGORIES.map((category) => {
        const entries = MTG_GLOSSARY.filter(
          (entry) =>
            entry.category === category &&
            (!needle || [entry.fr.name, entry.en.name, entry[lang].text].some((text) => normalize(text).includes(needle))),
        ).sort((a, b) => a[lang].name.localeCompare(b[lang].name, lang));
        if (entries.length === 0) return null;
        return (
          <section key={category} aria-labelledby={`glossary-${category}`} className="rounded-xl border bg-card">
            <h2 id={`glossary-${category}`} className="border-b px-4 py-2 font-semibold">
              {t(`glossary.categories.${category}`)}
            </h2>
            <dl className="divide-y">
              {entries.map((entry) => (
                <div key={entry.id} className="px-4 py-3">
                  <dt className="font-medium">
                    {entry[lang].name}
                    {/* Terme des cartes dans l'autre langue (anglais pour les francophones, français sinon). */}
                    <span className="ml-2 text-sm font-normal text-muted-foreground">({lang === "fr" ? entry.en.name : entry.fr.name})</span>
                  </dt>
                  <dd className="text-sm text-muted-foreground">{entry[lang].text}</dd>
                </div>
              ))}
            </dl>
          </section>
        );
      })}
    </div>
  );
}
