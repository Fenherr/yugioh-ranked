// Fin de saison par l'admin : classement archivé, cotes remises à zéro. Ne tourne que contre la base de
// développement (jamais en mode « prod ») : le classement y est sauvegardé puis restauré.

import { expect, test } from "@playwright/test";
import { TEST_PLAYERS } from "./fixtures";
import { adminPage, ratingOf, resetTestPlayers, restoreLadder, snapshotLadder } from "./helpers";

test("l'admin termine la saison : classement archivé, cotes et placement remis à zéro", async ({ browser, baseURL }) => {
  await resetTestPlayers(baseURL);
  const snapshot = await snapshotLadder();
  const season = snapshot.season;
  const admin = await adminPage(browser, baseURL!);
  try {
    const page = admin.page;
    await page.goto("/admin");
    // Une carte par format classé : Yu-Gi-Oh! Standard est la première.
    await expect(page.getByText(`Yu-Gi-Oh! Standard · saison ${season}`, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Terminer la saison et réinitialiser le classement" }).first().click();
    const submit = page.getByRole("button", { name: "Terminer la saison", exact: true });
    await expect(submit).toBeDisabled();
    await page.getByLabel("Phrase de confirmation").fill("nouvelle saison");
    await submit.click();
    await expect(page.getByText(`Saison ${season} terminée : la saison ${season + 1} commence.`)).toBeVisible();
    await expect(page.getByText(`Yu-Gi-Oh! Standard · saison ${season + 1}`, { exact: true })).toBeVisible();
    expect(await ratingOf(TEST_PLAYERS[0])).toBe(1500);

    // Classement : nouvelle saison vide, l'ancienne est consultable.
    await page.goto("/leaderboard");
    const seasons = page.getByRole("navigation", { name: "Saisons" });
    await expect(seasons.getByRole("link", { name: `Saison ${season + 1} (en cours)` })).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("Personne n'est encore classé")).toBeVisible();
    await seasons.getByRole("link", { name: `Saison ${season}`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`saison=${season}`));
    const archive = page.getByRole("table", { name: `Classement final de la saison ${season}` });
    await expect(archive.getByRole("link", { name: "testeur1" })).toBeVisible();

    // Profil : retour en placement, résultat de la saison passée conservé.
    await page.goto("/profile/testeur1");
    await expect(page.getByText(`En placement (saison ${season + 1}) : 0/`)).toBeVisible();
    const past = page.getByRole("list", { name: "Saisons précédentes" });
    await expect(past).toContainText(`Saison ${season}`);
    await expect(past).toContainText(/#\d+/);
  } finally {
    await admin.close();
    await restoreLadder(snapshot);
  }
});
