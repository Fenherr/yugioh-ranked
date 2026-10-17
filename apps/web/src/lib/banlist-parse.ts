// Analyse des réponses des sources de banlists (fonctions pures, testées sur des réponses enregistrées).

import type { FormatId } from "@ygo/shared";

/** Statut d'une carte dans la liste d'un format. */
export type BanStatus = "FORBIDDEN" | "LIMITED" | "SEMI_LIMITED" | "BANNED" | "GAME_CHANGER" | "POINTS";

export type BanlistCard = { name: string; url: string; points?: number };
export type BanlistSection = { status: BanStatus; cards: BanlistCard[] };

export type Banlist = {
  format: FormatId;
  source: { name: string; url: string };
  /** Date de récupération (ISO). */
  fetchedAt: string;
  sections: BanlistSection[];
};

/** Nom de carte comparable entre sources (Konami écrit en majuscules, espaces multiples, ponctuation variable). */
export function cardKey(name: string) {
  return name.normalize("NFKD").toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** Chemin de la liste en vigueur, d'après la page d'accueil des listes officielles de Konami (`/en/limited/`). */
export function konamiCurrentListPath(indexHtml: string): string | null {
  return indexHtml.match(/href="(\/en\/limited\/list_\d{4}-\d{2}-\d{2}\/)"/)?.[1] ?? null;
}

/** Carte retirée de la liste (redevenue illimitée) à la dernière mise à jour, avec son ancien statut. */
export type FreedCard = { name: string; url: string; was: BanStatus };

/** Changements de la dernière mise à jour : cartes nouvelles ou changées (noms), cartes retirées. */
export type BanlistChanges = { fresh: string[]; freed: FreedCard[] };

const WAS: Record<string, BanStatus> = { "WAS FORBIDDEN": "FORBIDDEN", "WAS LIMITED": "LIMITED", "WAS SEMI-LIMITED": "SEMI_LIMITED" };

// Konami écrit les noms en majuscules : « MIND MASTER » → « Mind Master » (approximation pour l'affichage).
const SMALL_WORDS = new Set(["a", "an", "and", "at", "for", "from", "in", "of", "on", "the", "to", "with"]);
const titleCase = (name: string) =>
  name
    .toLowerCase()
    .replace(/(^|[\s\-"(])(\p{L}+)/gu, (_, sep: string, word: string) =>
      sep + (sep && sep !== "-" && SMALL_WORDS.has(word) ? word : word[0].toUpperCase() + word.slice(1)),
    );

/**
 * Liste officielle Konami, colonne « Remarks » (« New », « Was Limited »…) : cartes changées (en `cardKey`)
 * et cartes redevenues illimitées (statut « Unlimited »), avec leur ancien statut.
 */
export function konamiChanges(listHtml: string): { changed: string[]; freed: FreedCard[] } {
  const text = (cell: string) => cell.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const changed: string[] = [];
  const freed: FreedCard[] = [];
  for (const row of listHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? []) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => text(m[1]));
    if (cells.length < 5 || cells[1] === "Card Name" || !cells[4]) continue;
    const was = WAS[cells[4].toUpperCase()];
    if (cells[2].toUpperCase() === "UNLIMITED") {
      if (!was) continue;
      const name = titleCase(cells[1]);
      freed.push({ name, url: `https://ygoprodeck.com/card-database/?name=${encodeURIComponent(name)}`, was });
    } else changed.push(cardKey(cells[1]));
  }
  return { changed, freed: freed.sort(byName) };
}

/** Statut de chaque carte d'une liste (les points comptent : une carte Genesys qui change de coût a changé). */
export function banlistEntries(sections: BanlistSection[]): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const section of sections)
    for (const card of section.cards) entries[card.name] = card.points === undefined ? section.status : `${section.status}:${card.points}`;
  return entries;
}

/** Cartes ajoutées à la liste ou changées de statut entre deux versions. */
export function changedCards(previous: Record<string, string>, current: Record<string, string>): string[] {
  return Object.keys(current).filter((name) => previous[name] !== current[name]);
}

/** Même contenu (mêmes cartes, mêmes statuts) ? */
export function sameEntries(a: Record<string, string>, b: Record<string, string>) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((name) => a[name] === b[name]);
}

const byName = (a: BanlistCard, b: BanlistCard) => a.name.localeCompare(b.name, "en");

type YgoCard = {
  name: string;
  ygoprodeck_url?: string;
  banlist_info?: { ban_tcg?: string };
  misc_info?: { genesys_points?: number }[];
};

const ygoUrl = (card: YgoCard) => card.ygoprodeck_url ?? `https://ygoprodeck.com/card-database/?name=${encodeURIComponent(card.name)}`;

/** Liste Forbidden & Limited du TCG (YGOPRODeck, `banlist=tcg`). */
export function parseYgoBanlist(json: { data?: YgoCard[] }): BanlistSection[] {
  const groups: Record<string, BanlistCard[]> = { Forbidden: [], Limited: [], "Semi-Limited": [] };
  for (const card of json.data ?? []) {
    const status = card.banlist_info?.ban_tcg;
    if (status && status in groups) groups[status].push({ name: card.name, url: ygoUrl(card) });
  }
  return [
    { status: "FORBIDDEN", cards: groups.Forbidden.sort(byName) },
    { status: "LIMITED", cards: groups.Limited.sort(byName) },
    { status: "SEMI_LIMITED", cards: groups["Semi-Limited"].sort(byName) },
  ];
}

/** Cartes à points du Genesys (YGOPRODeck, `format=genesys&misc=yes`), des plus chères aux moins chères. */
export function parseGenesysPoints(json: { data?: YgoCard[] }): BanlistSection[] {
  const cards: BanlistCard[] = [];
  for (const card of json.data ?? []) {
    const points = card.misc_info?.[0]?.genesys_points ?? 0;
    if (points > 0) cards.push({ name: card.name, url: ygoUrl(card), points });
  }
  cards.sort((a, b) => (b.points ?? 0) - (a.points ?? 0) || byName(a, b));
  return [{ status: "POINTS", cards }];
}

/** Liste figée du format Edison (TCG, mars 2010), versionnée dans le dépôt. */
export function edisonSections(list: { FORBIDDEN: string[]; LIMITED: string[]; SEMI_LIMITED: string[] }): BanlistSection[] {
  const card = (name: string): BanlistCard => ({ name, url: `https://yugipedia.com/wiki/${encodeURIComponent(name.replaceAll(" ", "_"))}` });
  return [
    { status: "FORBIDDEN", cards: list.FORBIDDEN.map(card).sort(byName) },
    { status: "LIMITED", cards: list.LIMITED.map(card).sort(byName) },
    { status: "SEMI_LIMITED", cards: list.SEMI_LIMITED.map(card).sort(byName) },
  ];
}

type ScryfallCard = { name: string; scryfall_uri: string };

/** Cartes d'une recherche Scryfall (pages déjà concaténées). */
export function parseScryfallCards(cards: ScryfallCard[]): BanlistCard[] {
  return cards.map((c) => ({ name: c.name, url: c.scryfall_uri.split("?")[0] })).sort(byName);
}
