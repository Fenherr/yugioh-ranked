// Scénarios dépendant des minuteurs, sur l'instance de test aux durées raccourcies (voir E2E_TIMINGS).

import { expect, test } from "@playwright/test";
import { E2E_TIMINGS } from "../playwright.config";
import { TEST_PLAYERS } from "./fixtures";
import { declareVictory, matchDuelists, ratingOf, readyBoth, shownRatingDelta } from "./helpers";

// Marge pour le déclenchement des minuteurs côté serveur.
const after = (ms: number) => ({ timeout: ms + 10_000 });

// L'instance de test démarre à froid : compiler d'abord les pages utilisées, sinon la salle de match peut mettre
// plus longtemps à s'afficher que le temps de préparation raccourci et le match s'annule avant le test.
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  for (const path of ["/", "/play", "/match/prechauffage", "/profile/testeur1"]) await request.get(path, { timeout: 180_000 });
});

test("ready check manqué : match annulé, aucune cote modifiée", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;

  await p1.getByRole("button", { name: "Je suis prêt" }).click();
  await expect(p1.getByRole("button", { name: "Vous êtes prêt" })).toBeDisabled();

  for (const page of [p1, p2]) {
    await expect(page.getByRole("heading", { name: "Match annulé" })).toBeVisible(after(E2E_TIMINGS.readyCheck));
    await expect(page.getByText(/n'a pas confirmé être prêt à temps/)).toBeVisible();
  }
  await expect(p1.locator("video")).toHaveCount(0);
  expect(await ratingOf(TEST_PLAYERS[0])).toBe(1500);
  expect(await ratingOf(TEST_PLAYERS[1])).toBe(1500);

  await duel.close();
});

test("temps écoulé sans saisie : défaite des deux joueurs", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  await readyBoth(duel);

  // À la fin du chrono : saisie du résultat, avec l'option « aucun vainqueur ».
  for (const page of [p1, p2]) {
    await expect(page.getByRole("heading", { name: "Saisie du résultat" })).toBeVisible(after(E2E_TIMINGS.match));
    await expect(page.getByText("Temps écoulé")).toBeVisible();
    await expect(page.getByRole("button", { name: "Aucun vainqueur" })).toBeVisible();
    // Les PV sont figés.
    await expect(page.getByRole("button", { name: "−500" })).toBeDisabled();
  }

  // Personne ne saisit rien : défaite des deux.
  for (const page of [p1, p2]) {
    await expect(page.getByText("Défaite des deux joueurs")).toBeVisible(after(E2E_TIMINGS.resultEntry));
    expect(await shownRatingDelta(page)).toBeLessThan(0);
  }
  expect(await ratingOf(TEST_PLAYERS[0])).toBeLessThan(1500);
  expect(await ratingOf(TEST_PLAYERS[1])).toBeLessThan(1500);

  await duel.close();
});

test("adversaire déconnecté : la victoire déclarée est validée sans sa réponse", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  await readyBoth(duel);

  // Le joueur 2 ferme son onglet : le joueur 1 le voit.
  await p2.close();
  await expect(p1.getByText("testeur2 n'est pas connecté")).toBeVisible();

  await declareVictory(p1, "2-0");
  await expect(p1.getByText("En attente de confirmation")).toBeVisible();
  await expect(p1.getByText("Victoire !")).toBeVisible(after(E2E_TIMINGS.confirmation));
  expect(await ratingOf(TEST_PLAYERS[0])).toBeGreaterThan(1500);

  await duel.close();
});

test("match terminé avant le chrono puis aucune saisie : annulé", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  await readyBoth(duel);

  await p2.getByRole("button", { name: "Match terminé" }).click();
  await expect(p1.getByRole("heading", { name: "Saisie du résultat" })).toBeVisible();
  // Pas de « aucun vainqueur » quand le chrono n'est pas écoulé.
  await expect(p1.getByRole("button", { name: "Aucun vainqueur" })).toHaveCount(0);

  for (const page of [p1, p2]) {
    await expect(page.getByText(/Aucun résultat n'a été saisi à temps/)).toBeVisible(after(E2E_TIMINGS.resultEntry));
  }
  expect(await ratingOf(TEST_PLAYERS[0])).toBe(1500);

  await duel.close();
});
