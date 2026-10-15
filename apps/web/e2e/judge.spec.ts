// Appel à un judge : trois navigateurs (deux joueurs, un judge), vidéo spectateur, chat et pouvoirs du judge.

import { expect, type Page, test } from "@playwright/test";
import { TEST_PLAYERS } from "./fixtures";
import { expectRemoteVideoPlaying, judgePage, matchDuelists, ratingOf, readyBoth } from "./helpers";

const normalize = (text: string | null) => (text ?? "").replace(/\s/g, "");

/** Le joueur reçoit-il la voix du judge (piste audio active, alimentée par le micro simulé de Chromium) ? */
async function hearsJudge(page: Page) {
  return page.locator("audio[data-judge-voice]").evaluateAll((audios) =>
    audios.some((a) =>
      ((a as HTMLAudioElement).srcObject as MediaStream | null)
        ?.getAudioTracks()
        .some((track) => track.readyState === "live" && !track.muted),
    ),
  );
}

/** Les deux flux vidéo de la salle d'arbitrage reçoivent-ils des images ? */
async function judgeSeesBothFeeds(page: Page) {
  return page.locator("video").evaluateAll((videos) =>
    videos.length === 2 && videos.every((v) => (v as HTMLVideoElement).videoWidth > 0 && !(v as HTMLVideoElement).paused),
  );
}

test("appel à un judge : chat à trois, vidéo des deux terrains et décisions du judge", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  await readyBoth(duel);
  const judge = await judgePage(browser, baseURL!);

  // Le joueur 1 appelle un judge : les deux joueurs voient l'appel en attente.
  await p1.getByRole("button", { name: "Appeler un judge" }).click();
  for (const page of [p1, p2]) await expect(page.getByText("En attente d'un judge…")).toBeVisible();
  await expect(p2.getByRole("button", { name: "Appeler un judge" })).toHaveCount(0);

  // Le judge voit l'appel en direct dans son tableau et le prend.
  await judge.page.goto("/judge");
  const callRow = judge.page.getByRole("listitem").filter({ hasText: "testeur1 vs testeur2" });
  await expect(callRow).toContainText("Appelé par testeur1");
  await callRow.getByRole("button", { name: "Prendre l'appel" }).click();
  await judge.page.waitForURL(/\/judge\/matches\//);
  for (const page of [p1, p2]) await expect(page.getByText(/Judge\s+judge-e2e\s+est avec vous/)).toBeVisible();

  // Le judge voit les deux terrains ; la vidéo entre les joueurs n'est pas perturbée.
  await expect.poll(() => judgeSeesBothFeeds(judge.page), { message: "vidéos des deux joueurs chez le judge" }).toBe(true);
  for (const page of [p1, p2]) await expectRemoteVideoPlaying(page, "vidéo du duel après l'arrivée du judge");
  await expect(p1.getByText("Un judge observe le match.")).toHaveCount(0); // l'appel en cours s'affiche à la place

  // Le judge active son micro : les deux joueurs l'entendent ; il peut le couper.
  await judge.page.getByRole("button", { name: "Activer mon micro" }).click();
  await expect(judge.page.getByText("Les deux joueurs vous entendent.")).toBeVisible();
  for (const page of [p1, p2]) await expect.poll(() => hearsJudge(page), { message: "voix du judge chez le joueur" }).toBe(true);
  await judge.page.getByRole("button", { name: "Couper mon micro" }).click();
  await expect(judge.page.getByRole("button", { name: "Rétablir mon micro" })).toBeVisible();

  // Chat à trois.
  await p1.getByLabel("Message").fill("Il a activé Pot of Greed deux fois ce tour-ci.");
  await p1.getByLabel("Message").press("Enter");
  await expect(judge.page.getByText("Il a activé Pot of Greed deux fois ce tour-ci.")).toBeVisible();
  await judge.page.getByLabel("Message").fill("Je regarde la vidéo, un instant.");
  await judge.page.getByRole("button", { name: "Envoyer" }).click();
  for (const page of [p1, p2]) await expect(page.getByText("Je regarde la vidéo, un instant.")).toBeVisible();

  if (process.env.E2E_SCREENSHOTS) {
    await judge.page.setViewportSize({ width: 1440, height: 1200 });
    await judge.page.screenshot({ path: "test-results/judge-salle.png", fullPage: true });
    await p1.setViewportSize({ width: 1440, height: 1000 });
    await p1.screenshot({ path: "test-results/joueur-chat.png", fullPage: true });
  }

  // Temps additionnel : affiché chez les joueurs.
  await judge.page.getByRole("button", { name: "+3 min" }).click();
  for (const page of [p1, p2]) await expect(page.getByText("+3 min")).toBeVisible();
  await expect(p2.getByText("Le judge accorde 3 minutes supplémentaires.")).toBeVisible();

  // Correction des PV de testeur1 : visible en direct chez testeur2.
  await judge.page.getByLabel("PV testeur1").fill("4000");
  await judge.page.getByRole("button", { name: "Appliquer" }).click();
  await expect.poll(async () => normalize(await p2.getByText(/^PV de /).locator("..").textContent())).toContain("4000");

  // Perte de manche infligée à testeur2 : testeur1 mène 1-0.
  await judge.page.getByRole("button", { name: "testeur2", exact: true }).click();
  await expect(p1.getByText("Le judge inflige une perte de manche à testeur2.")).toBeVisible();
  await expect(p1.getByText("Manche 2")).toBeVisible();

  // Décision : victoire de testeur1, cotes mises à jour, appel clôturé.
  await judge.page.getByRole("button", { name: "Victoire de testeur1" }).click();
  await expect(p1.getByText("Victoire !")).toBeVisible();
  await expect(p2.getByText("Défaite", { exact: true })).toBeVisible();
  expect(await ratingOf(TEST_PLAYERS[0])).toBeGreaterThan(1500);
  await expect(p1.getByText("Match terminé : l'appel au judge est clôturé.")).toBeVisible();
  // L'appel est terminé : le judge revient au tableau des appels.
  await expect(judge.page).toHaveURL(/\/judge$/);

  await Promise.all([judge.close(), duel.close()]);
});

test("le judge clôture l'appel : il quitte le match, les joueurs continuent", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  await readyBoth(duel);
  const judge = await judgePage(browser, baseURL!);

  await p2.getByRole("button", { name: "Appeler un judge" }).click();
  await judge.page.goto("/judge");
  await judge.page
    .getByRole("listitem")
    .filter({ hasText: "testeur1 vs testeur2" })
    .getByRole("button", { name: "Prendre l'appel" })
    .click();
  await judge.page.waitForURL(/\/judge\/matches\//);

  await judge.page.getByRole("button", { name: "Clôturer l'appel" }).click();
  await expect(judge.page).toHaveURL(/\/judge$/);
  await expect(judge.page.getByText("Appel terminé : retour au tableau des appels.")).toBeVisible();
  // Le match continue ; un nouvel appel reste possible.
  await expect(p1.getByText("Le judge a clôturé l'appel. Le chat reste ouvert.")).toBeVisible();
  await expect(p1.getByRole("heading", { name: "Duel en cours" })).toBeVisible();
  await expect(p1.getByRole("button", { name: "Appeler un judge" })).toBeVisible();

  await Promise.all([judge.close(), duel.close()]);
});

test("un joueur ordinaire n'a pas accès au tableau des judges", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  await duel.p1.goto("/judge");
  await expect(duel.p1).toHaveURL(new RegExp(`^${baseURL}/$`));
  await duel.close();
});
