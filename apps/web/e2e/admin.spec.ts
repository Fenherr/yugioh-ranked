// Panneau d'administration : arbitrage d'un litige et suspension d'un joueur.

import { expect, test } from "@playwright/test";
import { TEST_PLAYERS } from "./fixtures";
import { adminPage, declareVictory, matchDuelists, ratingOf, readyBoth, resetTestPlayers } from "./helpers";

test.afterAll(() => resetTestPlayers()); // lève les suspensions éventuelles

test("litige : l'admin examine le journal et attribue la victoire", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;
  await readyBoth(duel);
  await p1.getByLabel("Montant de PV").fill("2000");
  await p1.getByLabel("Montant de PV").press("Enter");
  await expect(p1.getByRole("listitem").filter({ hasText: /^[-−]2\s000$/ })).toBeVisible();
  await declareVictory(p1, "2-0");
  await p2.getByRole("button", { name: "Contester" }).click();
  await expect(p2.getByRole("heading", { name: "Litige" })).toBeVisible();

  const admin = await adminPage(browser, baseURL!);
  await admin.page.goto("/admin");
  await expect(admin.page.getByText("Litiges à trancher")).toBeVisible();
  await admin.page.getByRole("link", { name: "Examiner" }).first().click();

  // Le journal retrace le match : PV, déclaration, contestation.
  await expect(admin.page.getByText("testeur1 a déclaré : victoire de testeur1 2-0.")).toBeVisible();
  const journal = admin.page.getByRole("list").filter({ hasText: "conteste le résultat" });
  await expect(journal).toContainText("PV -2000 → PV : 6000 / 8000");
  await expect(journal).toContainText("déclare sa victoire 2-0");

  if (process.env.E2E_SCREENSHOTS) {
    await admin.page.setViewportSize({ width: 1280, height: 1000 });
    await admin.page.screenshot({ path: "test-results/admin-litige.png", fullPage: true });
    await admin.page.goto("/admin");
    await admin.page.screenshot({ path: "test-results/admin-accueil.png", fullPage: true });
    await admin.page.goBack();
  }

  // L'admin donne raison au joueur 2 : les deux joueurs voient le résultat en direct.
  await admin.page.getByRole("button", { name: "Victoire de testeur2" }).click();
  await expect(admin.page.getByText("Décision enregistrée")).toBeVisible();
  await expect(p2.getByText("Victoire !")).toBeVisible();
  await expect(p1.getByText("Défaite", { exact: true })).toBeVisible();
  expect(await ratingOf(TEST_PLAYERS[1])).toBeGreaterThan(1500);
  await expect(admin.page.getByRole("listitem").filter({ hasText: "[Admin] admin-e2e" })).toContainText("Décision : victoire de testeur2");

  await Promise.all([admin.close(), duel.close()]);
});

test("suspension : session coupée, accès au jeu refusé, puis levée", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  const { p1, p2 } = duel;

  const admin = await adminPage(browser, baseURL!);
  await admin.page.goto("/admin/players?q=testeur1");
  const row = admin.page.getByRole("row").filter({ hasText: "testeur1@example.test" });
  await row.getByRole("button", { name: "Suspendre" }).click();
  await row.getByLabel("Durée de la suspension").selectOption("1d");
  await row.getByLabel("Motif").fill("Test de suspension");
  await row.getByRole("button", { name: "Confirmer" }).click();
  await expect(row).toContainText("Suspendu jusqu'au");
  await expect(row).toContainText("Test de suspension");
  if (process.env.E2E_SCREENSHOTS) await admin.page.screenshot({ path: "test-results/admin-joueurs.png", fullPage: true });

  // Son match en cours est annulé, et sa session est révoquée.
  await expect(p2.getByRole("heading", { name: "Match annulé" })).toBeVisible();
  await p1.goto("/play");
  await expect(p1).toHaveURL(/\/login/);

  // Levée de la suspension.
  await row.getByRole("button", { name: "Lever la suspension" }).click();
  await expect(row).toContainText("Actif");

  await Promise.all([admin.close(), duel.close()]);
});

test("un joueur non admin est redirigé hors du panneau", async ({ browser, baseURL }) => {
  const duel = await matchDuelists(browser, baseURL!);
  await duel.p1.goto("/admin");
  await expect(duel.p1).toHaveURL(new RegExp(`^${baseURL}/$`));
  await duel.close();
});
