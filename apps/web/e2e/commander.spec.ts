// Magic : Commander — parties à 3 et 4 joueurs (un navigateur par joueur, caméras simulées), judges, spectateurs.

import { expect, test } from "@playwright/test";
import { commanderPod, judgePage, playingVideos, readyAll, spectatorPage } from "./helpers";

test("sélecteur de jeu : page Jouer, classement et accueil en Magic", async ({ browser, baseURL }) => {
  const viewer = await spectatorPage(browser, baseURL!);
  const { page } = viewer;
  try {
    await page.goto("/play");
    // Choix refait tant qu'il n'a pas pris effet : au démarrage à froid du serveur de dev, la page peut ne pas
    // encore être interactive (choix ignoré) et le rafraîchissement des données serveur est parfois lent.
    await expect(async () => {
      await page.getByRole("combobox", { name: "Jeu" }).selectOption("MAGIC");
      await expect(page.getByRole("button", { name: "3 joueurs", exact: true })).toBeVisible({ timeout: 15_000 });
    }).toPass({ timeout: 60_000 });
    await expect(page.getByText("Chercher une partie de Commander")).toBeVisible();
    await page.goto("/leaderboard");
    await expect(page.getByText("Magic : Commander se joue en non classé")).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Vos parties de Magic en vrai/ })).toBeVisible();
    // Retour à Yu-Gi-Oh! : la page Jouer propose de nouveau le classé.
    await page.getByRole("combobox", { name: "Jeu" }).selectOption("YUGIOH");
    await page.goto("/play");
    await expect(page.getByRole("button", { name: "Duel classé" })).toBeVisible();
  } finally {
    await viewer.close();
  }
});

test("Commander à 3 : caméras croisées, compteurs, élimination, appel au judge, résultat confirmé par tous", async ({ browser, baseURL }) => {
  const judge = await judgePage(browser, baseURL!);
  const pod = await commanderPod(browser, baseURL!, 3);
  const [p1, p2, p3] = pod.pages;
  try {
    // Ready check commun, puis partie sans chrono ; chaque joueur voit ses deux adversaires.
    await expect(p1.getByRole("heading", { name: "Préparation" })).toBeVisible();
    await readyAll(pod);
    for (const page of pod.pages) await expect.poll(() => playingVideos(page), { message: "vidéos à 3 joueurs" }).toBe(3);
    if (process.env.E2E_SCREENSHOTS) {
      await p1.setViewportSize({ width: 1600, height: 1000 });
      await p1.screenshot({ path: "test-results/commander-3.png", fullPage: true });
    }

    // PV (40 au départ) et blessures de commandant, visibles des autres joueurs.
    const mine = p1.getByRole("region", { name: "Mes compteurs" });
    await mine.getByRole("button", { name: "−5", exact: true }).click();
    await expect(p2.getByLabel("PV de testeur1").first()).toHaveText("35");
    await mine.getByRole("button", { name: "+5 blessure(s) du commandant de testeur2" }).click();
    await expect(p3.getByLabel("PV de testeur1").first()).toHaveText("30");

    // 10 poisons : testeur3 est éliminé.
    const poison = p3.getByRole("region", { name: "Mes compteurs" }).getByRole("button", { name: "Ajouter un marqueur poison" });
    for (let i = 0; i < 10; i++) await poison.click();
    await expect(p1.getByText("Éliminé").first()).toBeVisible();

    // Le judge (qui n'arbitre que Magic) est prévenu de l'appel, même hors du tableau des appels.
    await judge.page.goto("/judge");
    const yugioh = judge.page.getByRole("checkbox", { name: "Yu-Gi-Oh!" });
    if (await yugioh.isChecked()) {
      await yugioh.uncheck();
      await expect(judge.page.getByText("Jeux arbitrés enregistrés.")).toBeVisible();
    }
    // Navigation dans le site (l'alerte reste abonnée), comme un judge qui quitte le tableau des appels.
    await judge.page.getByRole("link", { name: "Duel Arena" }).click();
    await judge.page.waitForURL(new RegExp(`^${baseURL}/$`));
    await p2.getByRole("button", { name: "Appeler un judge" }).first().click();
    await expect(judge.page.getByText("Nouvel appel à un judge")).toBeVisible();
    await judge.page.goto("/judge");
    await expect(judge.page.getByRole("listitem").filter({ hasText: "Magic Commander" }).first()).toBeVisible();

    // testeur2 annonce sa victoire ; les deux autres confirment.
    await p2.getByRole("button", { name: "Annoncer le résultat" }).click();
    await p2.getByText("Moi", { exact: true }).click();
    await p2.getByRole("button", { name: "Valider" }).click();
    await expect(p1.getByText("Confirmations : 1/3.")).toBeVisible();
    await p1.getByRole("button", { name: "Confirmer" }).click();
    await p3.getByRole("button", { name: "Confirmer" }).click();
    await expect(p2.getByText("Victoire !")).toBeVisible();
    await expect(p1.getByText("Victoire de testeur2").first()).toBeVisible();
    await expect(p1.getByRole("list", { name: "Classement de la partie" })).toContainText("testeur2");
  } finally {
    await pod.close();
    await judge.close();
  }
});

test("Commander à 4 : grille de caméras, spectateur, abandons → victoire du dernier en jeu", async ({ browser, baseURL }) => {
  const pod = await commanderPod(browser, baseURL!, 4);
  const viewer = await spectatorPage(browser, baseURL!);
  try {
    await readyAll(pod);
    for (const page of pod.pages) await expect.poll(() => playingVideos(page), { message: "vidéos à 4 joueurs" }).toBe(4);
    if (process.env.E2E_SCREENSHOTS) {
      await pod.pages[0].setViewportSize({ width: 1600, height: 1000 });
      await pod.pages[0].screenshot({ path: "test-results/commander-4.png", fullPage: true });
    }

    // Le spectateur voit les quatre terrains et les PV de chacun.
    await viewer.page.goto(pod.pages[0].url().replace("/match/", "/watch/"));
    await expect.poll(() => playingVideos(viewer.page), { message: "vidéos chez le spectateur" }).toBe(4);
    await expect(viewer.page.getByLabel("PV de testeur4").first()).toHaveText("40");
    if (process.env.E2E_SCREENSHOTS) {
      await viewer.page.setViewportSize({ width: 1600, height: 1000 });
      await viewer.page.screenshot({ path: "test-results/commander-spectateur.png", fullPage: true });
    }

    // Trois abandons : testeur4 gagne automatiquement.
    for (const page of pod.pages.slice(0, 3)) await page.getByRole("button", { name: "J'abandonne la partie" }).click();
    await expect(pod.pages[3].getByText("Victoire !")).toBeVisible();
    await expect(pod.pages[3].getByText("Tous les autres joueurs ont abandonné.")).toBeVisible();
    await expect(viewer.page.getByText("Victoire de testeur4")).toBeVisible();
  } finally {
    await viewer.close();
    await pod.close();
  }
});
