// Page d'accueil : bouton d'inscription réservé aux visiteurs, carrousel des matchs en cours pour les membres.

import { expect, test } from "@playwright/test";
import { matchDuelists, readyBoth, resetTestPlayers, spectatorPage } from "./helpers";

test("accueil : « Créer un compte » pour les visiteurs seulement, carrousel des matchs en cours", async ({ page, browser, baseURL }) => {
  // Visiteur : bouton d'inscription, pas de carrousel.
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Créer un compte" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Matchs en cours" })).toHaveCount(0);

  // Membre connecté sans match en cours : ni bouton d'inscription, ni carrousel.
  await resetTestPlayers(baseURL);
  const viewer = await spectatorPage(browser, baseURL!);
  await viewer.page.goto("/");
  await expect(viewer.page.getByRole("link", { name: "Jouer maintenant" })).toBeVisible();
  await expect(viewer.page.getByRole("link", { name: "Créer un compte" })).toHaveCount(0);
  await expect(viewer.page.getByRole("region", { name: "Matchs en cours" })).toHaveCount(0);

  // Un duel commence : il apparaît dans le carrousel, d'où l'on peut le regarder.
  const duel = await matchDuelists(browser, baseURL!);
  await readyBoth(duel);
  await viewer.page.reload();
  const carousel = viewer.page.getByRole("region", { name: "Matchs en cours" });
  const card = carousel.getByRole("listitem").filter({ hasText: "testeur1" });
  await expect(card).toContainText("testeur2");
  await expect(card).toContainText("En direct");
  await expect(card).toContainText(/(49|50):\d\d/);
  if (process.env.E2E_SCREENSHOTS) await viewer.page.screenshot({ path: "test-results/accueil-carrousel.png" });
  await card.getByRole("link", { name: "Regarder" }).click();
  await viewer.page.waitForURL(/\/watch\//);

  await Promise.all([viewer.close(), duel.close()]);
});
