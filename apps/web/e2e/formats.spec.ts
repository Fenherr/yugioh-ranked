// Formats : duel Magic Standard (20 PV, cote propre au format), banlists et glossaire Magic.

import { expect, test } from "@playwright/test";
import { TEST_PLAYERS } from "./fixtures";
import { matchDuelists, ratingOf, readyBoth, spectatorPage } from "./helpers";

const normalize = (text: string | null) => (text ?? "").replace(/\s/g, "");

test("Magic Standard : duel classé à 20 PV, raccourcis de Magic, cote du format seule modifiée", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!, { format: { game: "MAGIC", id: "MTG_STANDARD" } });
  const { p1, p2 } = duel;
  try {
    await expect(p1.getByText(/Magic Standard · Duel classé/)).toBeVisible();
    await readyBoth(duel);
    await expect.poll(async () => normalize(await p2.getByText(/^PV de /).locator("..").textContent())).toContain("20");
    // Raccourcis de Magic : −1 / −2 / −3 / −5, pas de « ½ ».
    await expect(p1.getByRole("button", { name: "−5", exact: true })).toBeVisible();
    await expect(p1.getByRole("button", { name: "½" })).toHaveCount(0);
    await p1.getByRole("button", { name: "−5", exact: true }).click();
    await expect.poll(async () => normalize(await p2.getByText(/^PV de /).locator("..").textContent())).toContain("15");

    const standardBefore = await ratingOf(TEST_PLAYERS[1]);
    await p1.getByRole("button", { name: "Abandonner" }).click();
    await expect(p2.getByText("Victoire !")).toBeVisible();
    expect(await ratingOf(TEST_PLAYERS[1], "MTG_STANDARD")).toBeGreaterThan(1500);
    expect(await ratingOf(TEST_PLAYERS[1])).toBe(standardBefore);

    // Classement du format choisi dans l'en-tête.
    await p2.goto("/leaderboard");
    await expect(p2.getByRole("navigation", { name: "Saisons" })).toContainText("Magic Standard");
  } finally {
    await duel.close();
  }
});

test("banlist et glossaire : formats du jeu choisi, liste Edison figée, recherche", async ({ browser, baseURL }) => {
  const viewer = await spectatorPage(browser, baseURL!);
  const { page } = viewer;
  try {
    // Yu-Gi-Oh! : trois formats ; Edison est la liste figée de mars 2010.
    await page.goto("/banlist?format=YGO_EDISON");
    const formats = page.getByRole("navigation", { name: "Formats" });
    await expect(formats.getByRole("link")).toHaveText(["Yu-Gi-Oh! Standard", "Yu-Gi-Oh! Genesys", "Yu-Gi-Oh! Edison"]);
    await expect(page.getByText("Liste figée (mars 2010) : elle ne change plus.")).toBeVisible();
    const forbidden = page.getByRole("region", { name: "Interdites" });
    await expect(forbidden).toContainText("43 cartes");
    await page.getByLabel("Rechercher une carte").fill("cyber");
    await expect(forbidden.getByRole("link")).toHaveText(["Cyber Jar", "Cyber-Stein"]);
    // Onglets comme la liste officielle : une section à la fois ; Edison, figée, n'a pas de changements récents.
    await page.getByRole("tab", { name: /^Limitées/ }).click();
    await expect(page.getByRole("region", { name: /^Limitées/ })).toBeVisible();
    await expect(forbidden).toHaveCount(0);
    await page.getByRole("tab", { name: /^Derniers changements/ }).click();
    await expect(page.getByText("Aucun changement lors de la dernière mise à jour connue.")).toBeVisible();

    // Magic : le glossaire apparaît dans l'en-tête.
    await page.getByRole("combobox", { name: "Jeu" }).selectOption("MAGIC");
    await expect(page.getByRole("link", { name: "Glossaire" })).toBeVisible();
    await page.getByRole("link", { name: "Glossaire" }).click();
    await expect(page.getByRole("heading", { name: "Glossaire Magic" })).toBeVisible();
    await expect(page.getByText("Contact mortel")).toBeVisible();
    await page.getByLabel("Rechercher un mot-clé").fill("pietinement");
    await expect(page.getByText("Piétinement")).toBeVisible();
    await expect(page.getByText("Contact mortel")).toHaveCount(0);
    await page.getByRole("combobox", { name: "Jeu" }).selectOption("YUGIOH");
  } finally {
    await viewer.close();
  }
});
