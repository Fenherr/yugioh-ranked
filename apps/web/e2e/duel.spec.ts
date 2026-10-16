// Scénarios de duel aux durées réelles, entre deux navigateurs (caméras simulées) sur le serveur de dev.
// Prérequis : services Docker lancés et comptes de test existants (voir fixtures.ts).

import { expect, test } from "@playwright/test";
import { TEST_PLAYERS } from "./fixtures";
import { declareVictory, expectRemoteVideoPlaying, matchDuelists, ratingOf, readyBoth, shownRatingDelta } from "./helpers";

const normalize = (text: string | null) => (text ?? "").replace(/\s/g, "");

test("duel complet : webcams, micro, PV, rechargement, manches, victoire confirmée", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;

  // Webcams : chaque joueur voit le flux de l'autre.
  for (const page of [p1, p2]) {
    await expect(page.getByRole("button", { name: "Je suis prêt" })).toBeEnabled();
    await expectRemoteVideoPlaying(page);
  }

  // Micro coupé : l'adversaire le voit.
  await p1.keyboard.press("m");
  await expect(p1.getByRole("button", { name: "Micro coupé" })).toBeVisible();
  await expect(p2.getByLabel("Micro coupé")).toBeVisible();
  await p1.keyboard.press("m");
  await expect(p2.getByLabel("Micro coupé")).toHaveCount(0);

  await readyBoth(duel);

  // PV : le joueur 1 encaisse 1500, le joueur 2 le voit.
  await p1.getByLabel("Montant de PV").fill("1500");
  await p1.getByLabel("Montant de PV").press("Enter");
  await expect.poll(async () => normalize(await p2.getByText(/^PV de /).locator("..").textContent())).toContain("6500");

  // Captures de la salle (E2E_SCREENSHOTS=1) pour vérifier la mise en page.
  if (process.env.E2E_SCREENSHOTS) {
    await p2.setViewportSize({ width: 1440, height: 1100 });
    await p2.screenshot({ path: "test-results/salle-desktop.png", fullPage: true });
    await p1.setViewportSize({ width: 390, height: 844 });
    await p1.screenshot({ path: "test-results/salle-mobile.png", fullPage: true });
  }

  // Rechargement de page en plein match : vidéo et PV reviennent.
  await p2.reload();
  await expect(p2.getByRole("heading", { name: "Duel en cours" })).toBeVisible();
  for (const page of [p1, p2]) await expectRemoteVideoPlaying(page, "vidéo après rechargement");
  await expect.poll(async () => normalize(await p2.getByText(/^PV de /).locator("..").textContent())).toContain("6500");

  // Manches : le joueur 1 perd deux manches.
  await p1.getByRole("button", { name: "J'ai perdu la manche" }).click();
  await expect(p1.getByText("Manche 2")).toBeVisible();
  await expect(p2.getByText("Manche 2")).toBeVisible();
  await p1.getByRole("button", { name: "J'ai perdu la manche" }).click();
  await expect(p2.getByText("Vous remportez le Bo3 2-0 !")).toBeVisible();

  // Déclaration (score pré-rempli) puis confirmation.
  await declareVictory(p2);
  await p1.getByRole("button", { name: "Confirmer" }).click();

  await expect(p2.getByText("Victoire !")).toBeVisible();
  await expect(p1.getByText("Défaite", { exact: true })).toBeVisible();
  expect(await shownRatingDelta(p2)).toBeGreaterThan(0);
  expect(await shownRatingDelta(p1)).toBeLessThan(0);
  // Fin du match : les caméras sont libérées.
  await expect(p1.locator("video")).toHaveCount(0);

  await duel.close();
});

test("réglage caméras de même taille, et PV gérés depuis le plein écran", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  const matchUrl = p1.url();

  // Le joueur 1 choisit d'afficher sa caméra à la même taille que celle de l'adversaire.
  await p1.goto("/settings");
  await p1.getByRole("switch", { name: "Afficher ma caméra à la même taille que celle de l'adversaire" }).check();
  await expect(p1.getByText("Les deux caméras seront de la même taille.")).toBeVisible();
  await p1.goto(matchUrl);
  await readyBoth(duel);
  const widths = (page: typeof p1) => page.locator("video").evaluateAll((videos) => videos.map((v) => Math.round(v.getBoundingClientRect().width)));
  await expect.poll(async () => { const [remote, local] = await widths(p1); return remote === local; }).toBe(true);
  // Réglage par défaut chez le joueur 2 : sa caméra reste plus petite.
  const [remote2, local2] = await widths(p2);
  expect(local2).toBeLessThan(remote2);

  // Plein écran sur la vidéo de l'adversaire : la barre des PV permet de jouer sans en sortir.
  await p2.getByRole("button", { name: "Plein écran" }).click();
  const bar = p2.getByRole("region", { name: "Points de vie (plein écran)" });
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "−500" }).click();
  await bar.getByLabel("Montant de PV").fill("1000");
  await bar.getByLabel("Montant de PV").press("Enter");
  await expect(bar.getByLabel("Vos PV")).toHaveText(/6\s500/);
  if (process.env.E2E_SCREENSHOTS) await p2.screenshot({ path: "test-results/plein-ecran-pv.png" });
  await expect.poll(async () => normalize(await p1.getByText(/^PV de /).locator("..").textContent())).toContain("6500");
  // La barre se replie, puis revient.
  await bar.getByRole("button", { name: "Masquer la barre des PV" }).click();
  await expect(bar).toHaveCount(0);
  await p2.getByRole("button", { name: "Afficher les PV" }).click();
  await expect(bar).toBeVisible();
  await p2.evaluate(() => document.exitFullscreen());
  await expect(bar).toHaveCount(0);

  await p1.getByRole("button", { name: "Abandonner" }).click();
  await expect(p2.getByText("Victoire !")).toBeVisible();
  await duel.close();
});

test("contestation : le match part en litige, sans changement de cote", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  await readyBoth(duel);

  await declareVictory(p1, "2-1");
  await expect(p1.getByText("En attente de confirmation")).toBeVisible();
  await expect(p2.getByText("testeur1 a déclaré un résultat")).toBeVisible();
  await expect(p2.getByText(/victoire de votre adversaire 2-1/)).toBeVisible();

  await p2.getByRole("button", { name: "Contester" }).click();
  for (const page of [p1, p2]) {
    await expect(page.getByRole("heading", { name: "Litige" })).toBeVisible();
    await expect(page.getByText("Résultat contesté")).toBeVisible();
  }
  expect(await ratingOf(TEST_PLAYERS[0])).toBe(1500);
  expect(await ratingOf(TEST_PLAYERS[1])).toBe(1500);

  await duel.close();
});

test("abandon : victoire immédiate de l'adversaire", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  await readyBoth(duel);

  await p1.getByRole("button", { name: "Abandonner" }).click();
  await expect(p1.getByText("Vous avez abandonné.")).toBeVisible();
  await expect(p2.getByText("Votre adversaire a abandonné.")).toBeVisible();
  await expect(p2.getByText("Victoire !")).toBeVisible();
  expect(await ratingOf(TEST_PLAYERS[1])).toBeGreaterThan(1500);

  await duel.close();
});
