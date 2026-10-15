import { INTL_LOCALES, type Locale } from "./config";

/** Formes plurielles (règles CLDR : le polonais utilise « few » et « many »). */
export type Plural = { one?: string; few?: string; many?: string; other: string };

/** Déclare un texte au pluriel : `p({ one: "{count} match", other: "{count} matchs" })`. */
export const p = (forms: Plural): Plural => forms;

type Tree = { [key: string]: string | Plural | Tree };
const isPlural = (value: unknown): value is Plural =>
  typeof value === "object" && value !== null && typeof (value as Plural).other === "string";

/** Clés « a.b.c » de toutes les feuilles d'un dictionnaire. */
export type Keys<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string | Plural ? `${Prefix}${K}` : Keys<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type Vars = Record<string, string | number>;

/**
 * Traducteur pour un dictionnaire : `t("play.title")`, `t("play.left", { count: 3 })`.
 * `{nom}` est remplacé par la variable du même nom ; avec `count`, la forme plurielle est choisie.
 */
export function createTranslator<M extends Tree>(messages: M, locale: Locale) {
  const rules = new Intl.PluralRules(INTL_LOCALES[locale]);
  return function t(key: Keys<M>, vars?: Vars): string {
    let value: unknown = messages;
    for (const part of (key as string).split(".")) value = (value as Tree | undefined)?.[part];
    if (isPlural(value)) {
      const count = Number(vars?.count ?? 0);
      const form = rules.select(count) as keyof Plural;
      value = value[form] ?? value.other;
    }
    if (typeof value !== "string") return key as string;
    return vars ? value.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match)) : value;
  };
}
