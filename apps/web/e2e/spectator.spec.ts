// Mode spectateur : trois navigateurs (deux joueurs, un membre qui regarde).

import { expect, type Page, test } from "@playwright/test";
import { matchDuelists, readyBoth, spectatorPage } from "./helpers";

/** Les deux flux vidéo reçus par le spectateur : images et piste audio (le son des joueurs est transmis). */
async function spectatorFeeds(page: Page) {
  return page.locator("video").evaluateAll((videos) =>
    videos.map((v) => {
      const video = v as HTMLVideoElement;
      const tracks = (video.srcObject as MediaStream | null)?.getTracks() ?? [];
      return { playing: video.videoWidth > 0 && !video.paused, audio: tracks.some((t) => t.kind === "audio") };
    }),
  );
}

test("un membre regarde un duel en direct : vidéo, son, PV, chat privé, résultat", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  await readyBoth(duel);
  const viewer = await spectatorPage(browser, baseURL!);

  // Un joueur ne peut pas regarder son propre duel en spectateur : retour à sa salle de match.
  const matchUrl = p1.url();
  await p1.goto(matchUrl.replace("/match/", "/watch/"));
  await expect(p1).toHaveURL(matchUrl);
  await expect(p1.getByRole("heading", { name: "Duel en cours" })).toBeVisible();

  // Le match apparaît dans la liste des matchs en direct.
  await viewer.page.goto("/watch");
  const row = viewer.page.getByRole("listitem").filter({ hasText: /testeur1\s+0 – 0\s+testeur2/ });
  await expect(row).toContainText("0/5");
  // Cote moyenne de l'affiche et temps restant au chrono (50 minutes au départ).
  await expect(row.getByLabel("Cote moyenne 1500")).toBeVisible();
  await expect(row.getByLabel(/^Temps restant (49|50):\d\d$/)).toBeVisible();
  await expect(row).toContainText("Classé ·");
  if (process.env.E2E_SCREENSHOTS) await viewer.page.screenshot({ path: "test-results/spectateur-liste.png" });
  await row.getByRole("link", { name: "Regarder" }).click();
  await viewer.page.waitForURL(/\/watch\//);

  // Le spectateur voit les deux terrains, avec le son ; les joueurs savent qu'on les regarde.
  await expect
    .poll(() => spectatorFeeds(viewer.page), { message: "vidéos chez le spectateur" })
    .toEqual([
      { playing: true, audio: true },
      { playing: true, audio: true },
    ]);
  for (const page of [p1, p2]) await expect(page.getByText("1 spectateur")).toBeVisible();
  await expect(viewer.page.getByTitle("Spectateurs").filter({ visible: true })).toContainText("1/5");

  if (process.env.E2E_SCREENSHOTS) {
    await viewer.page.setViewportSize({ width: 1440, height: 900 });
    await viewer.page.screenshot({ path: "test-results/spectateur-salle.png" });
  }

  // Les PV se mettent à jour en direct.
  await p1.getByLabel("Montant de PV").fill("1500");
  await p1.getByLabel("Montant de PV").press("Enter");
  await expect(viewer.page.getByLabel("PV de testeur1")).toHaveText(/6\s500/);

  // Le chat des joueurs reste privé.
  await p1.getByRole("button", { name: "Ouvrir le chat" }).click();
  await p1.getByLabel("Message").fill("Message privé entre joueurs");
  await p1.getByLabel("Message").press("Enter");
  await expect(p1.getByText("Message privé entre joueurs")).toBeVisible();
  await viewer.page.waitForTimeout(500);
  await expect(viewer.page.getByText("Message privé entre joueurs")).toHaveCount(0);

  // Le chat des spectateurs, lui, n'arrive pas aux joueurs.
  const spectatorChat = viewer.page.getByRole("region", { name: "Chat des spectateurs" });
  await spectatorChat.getByLabel("Message").fill("Quel duel !");
  await spectatorChat.getByLabel("Message").press("Enter");
  await expect(spectatorChat.getByText("Quel duel !")).toBeVisible();
  // Après un rechargement, l'historique du chat est conservé.
  await viewer.page.reload();
  await expect(viewer.page.getByRole("region", { name: "Chat des spectateurs" }).getByText("Quel duel !")).toBeVisible();
  for (const page of [p1, p2]) await expect(page.getByText("Quel duel !")).toHaveCount(0);
  if (process.env.E2E_SCREENSHOTS) {
    await viewer.page.setViewportSize({ width: 1600, height: 1000 });
    await viewer.page.screenshot({ path: "test-results/spectateur-chat.png", fullPage: true });
  }

  // Fin du match : le spectateur voit le résultat.
  await p1.getByRole("button", { name: "Abandonner" }).click();
  await expect(viewer.page.getByText("Victoire de testeur2")).toBeVisible();

  await Promise.all([viewer.close(), duel.close()]);
});

test("un joueur qui refuse les spectateurs rend son match invisible", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1 } = duel;

  await p1.goto("/settings");
  const toggle = p1.getByRole("switch", { name: "Autoriser les spectateurs à regarder mes matchs" });
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(p1.getByText("Vos prochains matchs ne seront plus visibles.")).toBeVisible();

  const viewer = await spectatorPage(browser, baseURL!);
  await viewer.page.goto("/watch");
  await expect(viewer.page.getByText("Chargement…")).toHaveCount(0);
  await expect(viewer.page.getByRole("listitem").filter({ hasText: /testeur1.*testeur2/ })).toHaveCount(0);

  // L'accès direct par l'adresse du match est aussi refusé.
  const matchId = new URL(duel.p2.url()).pathname.split("/").pop();
  await viewer.page.goto(`/watch/${matchId}`);
  await expect(viewer.page.getByText("Les joueurs de ce match n'acceptent pas les spectateurs.")).toBeVisible();

  await Promise.all([viewer.close(), duel.close()]);
});
