// Analyse des réponses des sources de banlists, sur des extraits de réponses réelles (sans réseau).

import assert from "node:assert/strict";
import { test } from "node:test";
import edison from "../data/edison-march-2010.json";
import {
  banlistEntries,
  cardKey,
  changedCards,
  edisonSections,
  parseGenesysPoints,
  parseScryfallCards,
  konamiChanges,
  konamiCurrentListPath,
  parseYgoBanlist,
  sameEntries,
} from "./banlist-parse";

test("Yu-Gi-Oh! TCG : cartes réparties entre interdites, limitées et semi-limitées, triées par nom", () => {
  const sections = parseYgoBanlist({
    data: [
      { name: "Aerial Eater", banlist_info: { ban_tcg: "Forbidden" }, ygoprodeck_url: "https://ygoprodeck.com/card/aerial-eater" },
      { name: "\"A Case for K9\"", banlist_info: { ban_tcg: "Limited" } },
      { name: "Abyss Dweller", banlist_info: { ban_tcg: "Forbidden" } },
      { name: "Ash Blossom", banlist_info: { ban_tcg: "Semi-Limited" } },
      { name: "Hors liste", banlist_info: {} },
    ],
  });
  assert.deepEqual(sections.map((s) => [s.status, s.cards.map((c) => c.name)]), [
    ["FORBIDDEN", ["Abyss Dweller", "Aerial Eater"]],
    ["LIMITED", ["\"A Case for K9\""]],
    ["SEMI_LIMITED", ["Ash Blossom"]],
  ]);
  assert.equal(sections[0].cards[1].url, "https://ygoprodeck.com/card/aerial-eater");
});

test("Genesys : seules les cartes à points, des plus chères aux moins chères", () => {
  const [section] = parseGenesysPoints({
    data: [
      { name: "A Hero Lives", misc_info: [{ genesys_points: 30 }] },
      { name: "Abyss Dweller", misc_info: [{ genesys_points: 100 }] },
      { name: "Sans coût", misc_info: [{ genesys_points: 0 }] },
      { name: "Aiwass", misc_info: [{ genesys_points: 2 }] },
    ],
  });
  assert.deepEqual(section.cards.map((c) => [c.name, c.points]), [
    ["Abyss Dweller", 100],
    ["A Hero Lives", 30],
    ["Aiwass", 2],
  ]);
});

test("Edison : liste figée de mars 2010 (43 interdites, 70 limitées, 19 semi-limitées)", () => {
  const sections = edisonSections(edison);
  assert.deepEqual(sections.map((s) => s.cards.length), [43, 70, 19]);
  assert.ok(sections[0].cards.some((c) => c.name === "Cyber Jar"));
});

test("Scryfall : noms triés, adresse de la fiche sans paramètres de suivi", () => {
  const cards = parseScryfallCards([
    { name: "Heartfire Hero", scryfall_uri: "https://scryfall.com/card/blb/138/heartfire-hero?utm_source=api" },
    { name: "Abuelo's Awakening", scryfall_uri: "https://scryfall.com/card/dsk/1/abuelos-awakening?utm_source=api" },
  ]);
  assert.deepEqual(cards, [
    { name: "Abuelo's Awakening", url: "https://scryfall.com/card/dsk/1/abuelos-awakening" },
    { name: "Heartfire Hero", url: "https://scryfall.com/card/blb/138/heartfire-hero" },
  ]);
});

test("pastille « New » : cartes ajoutées ou changées de statut (points compris), pas les retirées", () => {
  const before = banlistEntries([
    { status: "FORBIDDEN", cards: [{ name: "A", url: "" }] },
    { status: "LIMITED", cards: [{ name: "B", url: "" }, { name: "C", url: "" }] },
  ]);
  const after = banlistEntries([
    { status: "FORBIDDEN", cards: [{ name: "A", url: "" }, { name: "B", url: "" }] },
    { status: "LIMITED", cards: [{ name: "D", url: "" }] },
  ]);
  assert.deepEqual(changedCards(before, after), ["B", "D"]);
  assert.equal(sameEntries(before, after), false);
  assert.equal(sameEntries(after, { ...after }), true);

  const points = (n: number) => banlistEntries([{ status: "POINTS", cards: [{ name: "E", url: "", points: n }] }]);
  assert.deepEqual(changedCards(points(10), points(20)), ["E"]);
  assert.deepEqual(changedCards(points(10), points(10)), []);
});

test("liste officielle Konami : liste en vigueur et cartes changées (colonne Remarks)", () => {
  assert.equal(
    konamiCurrentListPath('<a href="/en/limited/">x</a> <a href="/en/limited/list_2026-09-21/">Liste</a>'),
    "/en/limited/list_2026-09-21/",
  );
  const html = `<table class="cardlist centertable">
  <tr align="center" class="cardlist_atitle">
    <td><strong>Card Type</strong></td><td><strong>Card Name</strong></td>
    <td><strong>Advanced Format</strong></td><td><strong>Traditional Format</strong></td><td><strong>Remarks</strong></td>
  </tr>
  <tr class="cardlist_effect"><td>Monster/Effect</td><td>AGIDO THE    ANCIENT SENTINEL</td><td>Forbidden</td><td>Limited</td><td>&nbsp;</td></tr>
  <tr class="cardlist_effect"><td>Monster/Effect</td><td>ARCHLORD    KRISTYA</td><td>Forbidden</td><td>Limited</td><td>New</td></tr>
  <tr class="cardlist_effect"><td>Monster/Effect</td><td>BLACKWING - GOFU THE    VAGUE SHADOW</td><td>Forbidden</td><td>Limited</td><td>Was    Limited</td></tr>
  <tr class="cardlist_trap"><td>Trap</td><td>MIRAGE OF NIGHTMARE</td><td>Unlimited</td><td>Unlimited</td><td>Was Forbidden</td></tr>
  <tr class="cardlist_effect"><td>Monster/Effect</td><td>MIND MASTER</td><td>Unlimited</td><td>Unlimited</td><td>Was Forbidden</td></tr>
  <tr class="cardlist_effect"><td>Spell</td><td>M-X-SABER INVOKER</td><td>Unlimited</td><td>Unlimited</td><td>Was Semi-Limited</td></tr>
</table>`;
  const { changed, freed } = konamiChanges(html);
  assert.deepEqual(changed, [cardKey("Archlord Kristya"), cardKey("Blackwing - Gofu the Vague Shadow")]);
  assert.equal(changed.includes(cardKey("Agido the Ancient Sentinel")), false);
  assert.deepEqual(freed.map((c) => [c.name, c.was]), [
    ["M-X-Saber Invoker", "SEMI_LIMITED"],
    ["Mind Master", "FORBIDDEN"],
    ["Mirage of Nightmare", "FORBIDDEN"],
  ]);
});
