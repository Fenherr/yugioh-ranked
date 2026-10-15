// Classement et profils, alimentés par un vrai match entre les deux comptes de test.

import { expect, test } from "@playwright/test";
import { TEST_PLAYERS } from "./fixtures";
import { matchDuelists, ratingOf, readyBoth } from "./helpers";

test("après un match : historique, graphique de cote et classement à jour", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  await readyBoth(duel);
  await p1.getByRole("button", { name: "Abandonner" }).click();
  await expect(p2.getByText("Victoire !")).toBeVisible();

  // Profil du vainqueur : le match le plus récent est en tête de l'historique.
  await p2.goto("/profile/testeur2");
  await expect(p2.getByRole("heading", { name: /testeur2/ })).toBeVisible();
  await expect(p2).toHaveTitle(/Profil de testeur2/);
  const firstRow = p2.getByRole("table").last().getByRole("row").nth(1);
  await expect(firstRow).toContainText("testeur1");
  await expect(firstRow).toContainText("Victoire");
  await expect(firstRow).toContainText("Abandon");
  await expect(firstRow).toContainText(/\+\d+/);
  await expect(p2.getByRole("img", { name: /Évolution de la cote sur \d+ matchs/ })).toBeVisible();

  // Le lien vers l'adversaire mène à son profil, où le même match est une défaite.
  await firstRow.getByRole("link", { name: "testeur1" }).click();
  await expect(p2).toHaveURL(/\/profile\/testeur1$/);
  const opponentRow = p2.getByRole("table").last().getByRole("row").nth(1);
  await expect(opponentRow).toContainText("Défaite");
  await expect(opponentRow).toContainText(/−\d+/);

  // Classement : filtres par palier et position du joueur connecté.
  await p2.goto("/leaderboard");
  await expect(p2.getByRole("heading", { name: "Classement" })).toBeVisible();
  await expect(p2.getByText("Votre position")).toBeVisible();
  await p2.getByRole("link", { name: "Bronze" }).click();
  await expect(p2).toHaveURL(/tier=Bronze/);
  await expect(p2.getByRole("link", { name: "Bronze" })).toHaveAttribute("aria-current", "page");

  await duel.close();
});

test("profil inconnu : page introuvable, non indexée", async ({ page }) => {
  // La page est rendue en streaming : le statut HTTP reste 200, Next.js ajoute un « noindex ».
  await page.goto("/profile/personne-de-ce-nom");
  await expect(page.getByRole("heading", { name: "Joueur introuvable" })).toBeVisible();
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
});

test("duel non classé : aucune cote modifiée, signalé dans l'historique", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!, { ranked: false });
  const { p1, p2 } = duel;
  await expect(p1.getByText("Duel non classé · Bo3")).toBeVisible();
  await readyBoth(duel);
  await p1.getByRole("button", { name: "Abandonner" }).click();
  await expect(p2.getByText("Victoire !")).toBeVisible();
  await expect(p2.getByText("Match non classé : aucune cote modifiée.")).toBeVisible();
  await expect(p2.getByLabel(/Variation de cote/)).toHaveCount(0);

  await p2.goto("/profile/testeur2");
  const firstRow = p2.getByRole("table").last().getByRole("row").nth(1);
  await expect(firstRow).toContainText("Victoire");
  await expect(firstRow).toContainText("Non classé");
  // Cotes inchangées (remises à 1500 au début du test).
  expect(await ratingOf(TEST_PLAYERS[0])).toBe(1500);
  expect(await ratingOf(TEST_PLAYERS[1])).toBe(1500);

  await duel.close();
});
