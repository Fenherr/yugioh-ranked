import "server-only";
import { type Prisma, prisma } from "@ygo/db";
import type { FormatId } from "@ygo/shared";
import { cacheLife, cacheTag } from "next/cache";
import edison from "@/data/edison-march-2010.json";
import {
  type Banlist,
  type BanlistChanges,
  type BanlistSection,
  banlistEntries,
  cardKey,
  changedCards,
  edisonSections,
  parseGenesysPoints,
  konamiChanges,
  konamiCurrentListPath,
  parseScryfallCards,
  parseYgoBanlist,
  sameEntries,
} from "./banlist-parse";

// Banlists de chaque format, récupérées auprès des sources de référence et mises en cache côté serveur :
// rafraîchies toutes les heures (Genesys, liste plus lourde : toutes les 6 heures). Pendant un rafraîchissement
// ou si la source est indisponible, la dernière version connue reste servie.

const YGOPRODECK = "https://db.ygoprodeck.com/api/v7/cardinfo.php";
const SCRYFALL = "https://api.scryfall.com/cards/search";
const KONAMI = "https://www.yugioh-card.com";
// Scryfall demande un User-Agent identifiable et un en-tête Accept.
const SCRYFALL_HEADERS = { "User-Agent": "DuelArena/1.0 (https://duelarena.fr)", Accept: "application/json" };

async function getJson<T>(url: string, headers?: Record<string, string>): Promise<T> {
  // `no-store` : seule la liste analysée est mise en cache (la réponse brute de Genesys pèse ~25 Mo).
  const response = await fetch(url, { headers, cache: "no-store" });
  if (!response.ok) throw new Error(`${url} : ${response.status}`);
  return (await response.json()) as T;
}

/** Toutes les cartes d'une recherche Scryfall (pagination suivie, 100 ms entre deux pages comme demandé). */
async function scryfallSearch(query: string) {
  type Page = { data: { name: string; scryfall_uri: string }[]; has_more: boolean; next_page?: string };
  const cards: Page["data"] = [];
  let url: string | undefined = `${SCRYFALL}?q=${encodeURIComponent(query)}&unique=cards&order=name`;
  while (url) {
    const page: Page = await getJson<Page>(url, SCRYFALL_HEADERS);
    cards.push(...page.data);
    url = page.has_more ? page.next_page : undefined;
    if (url) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return parseScryfallCards(cards);
}

const banlist = (format: FormatId, source: Banlist["source"], sections: BanlistSection[]): Banlist => ({
  format,
  source,
  fetchedAt: new Date().toISOString(),
  sections,
});

async function ygoStandard() {
  "use cache";
  cacheLife("hours");
  cacheTag("banlist");
  const json = await getJson<Parameters<typeof parseYgoBanlist>[0]>(`${YGOPRODECK}?banlist=tcg`);
  return banlist("YGO_STANDARD", { name: "YGOPRODeck (liste officielle TCG de Konami)", url: "https://www.yugioh-card.com/en/limited/" }, parseYgoBanlist(json));
}

/** Changements de la liste Forbidden & Limited officielle en vigueur (site de Konami). */
async function konamiListChanges() {
  "use cache";
  cacheLife("hours");
  cacheTag("banlist");
  const get = async (url: string) => {
    const response = await fetch(url, { headers: { "User-Agent": SCRYFALL_HEADERS["User-Agent"] }, cache: "no-store" });
    if (!response.ok) throw new Error(`${url} : ${response.status}`);
    return response.text();
  };
  const path = konamiCurrentListPath(await get(`${KONAMI}/en/limited/`));
  if (!path) throw new Error("Liste Konami en vigueur introuvable");
  return konamiChanges(await get(KONAMI + path));
}

async function ygoGenesys() {
  "use cache";
  cacheLife({ stale: 300, revalidate: 6 * 3600, expire: 7 * 86400 });
  cacheTag("banlist");
  const json = await getJson<Parameters<typeof parseGenesysPoints>[0]>(`${YGOPRODECK}?format=genesys&misc=yes`);
  return banlist("YGO_GENESYS", { name: "YGOPRODeck (liste de points officielle de Konami)", url: "https://www.yugioh-card.com/en/genesys/" }, parseGenesysPoints(json));
}

async function mtg(format: "MTG_STANDARD" | "MTG_PAUPER" | "MTG_COMMANDER") {
  "use cache";
  cacheLife("hours");
  cacheTag("banlist");
  const name = { MTG_STANDARD: "standard", MTG_PAUPER: "pauper", MTG_COMMANDER: "commander" }[format];
  const sections: BanlistSection[] = [{ status: "BANNED", cards: await scryfallSearch(`banned:${name}`) }];
  if (format === "MTG_COMMANDER") sections.push({ status: "GAME_CHANGER", cards: await scryfallSearch("is:gamechanger") });
  return banlist(format, { name: "Scryfall (listes officielles de Wizards of the Coast)", url: "https://magic.wizards.com/en/banned-restricted-list" }, sections);
}

/** Banlist d'un format. Edison : liste figée de mars 2010, sans source à interroger. */
export async function getBanlist(format: FormatId): Promise<Banlist> {
  switch (format) {
    case "YGO_STANDARD":
      return ygoStandard();
    case "YGO_GENESYS":
      return ygoGenesys();
    case "YGO_EDISON":
      return {
        format,
        source: { name: "Liste TCG de mars 2010 (format Edison)", url: "https://www.edisonformat.com/banlist.html" },
        fetchedAt: "2010-03-01T00:00:00.000Z",
        sections: edisonSections(edison),
      };
    default:
      return mtg(format);
  }
}

/**
 * Cartes nouvelles ou changées lors de la dernière mise à jour de la banlist (pastille « New »).
 * Autres formats que Yu-Gi-Oh! Standard : compare la liste affichée à la dernière version enregistrée : si elle a changé, elle devient la référence
 * et ses différences remplacent les précédentes. Première visite d'un format : aucune pastille.
 */
export async function recentChanges(list: Banlist): Promise<BanlistChanges> {
  if (list.format === "YGO_EDISON") return { fresh: [], freed: [] };
  // Yu-Gi-Oh! Standard : changements indiqués par Konami lui-même sur la liste officielle (plus fiable qu'une
  // comparaison de versions YGOPRODeck). Site indisponible : pas de pastille plutôt qu'une pastille fausse.
  if (list.format === "YGO_STANDARD") {
    try {
      const { changed, freed } = await konamiListChanges();
      const keys = new Set(changed);
      return { fresh: list.sections.flatMap((s) => s.cards.map((c) => c.name)).filter((name) => keys.has(cardKey(name))), freed };
    } catch (error) {
      console.error("Liste Konami indisponible", error);
      return { fresh: [], freed: [] };
    }
  }
  const entries = banlistEntries(list.sections);
  const snapshot = await prisma.banlistSnapshot.findUnique({ where: { format: list.format } });
  if (!snapshot) {
    await prisma.banlistSnapshot.create({ data: { format: list.format, entries, fresh: [] } }).catch(() => undefined);
    return { fresh: [], freed: [] };
  }
  const previous = snapshot.entries as Record<string, string>;
  if (sameEntries(previous, entries)) return { fresh: snapshot.fresh, freed: [] };
  const fresh = changedCards(previous, entries);
  await prisma.banlistSnapshot.update({
    where: { format: list.format },
    data: { entries: entries as Prisma.InputJsonObject, fresh },
  });
  return { fresh, freed: [] };
}
