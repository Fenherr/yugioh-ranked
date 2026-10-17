// Amis : demande, présence, messages privés, défi en non classé et accès au match d'un ami (trois navigateurs).

import { expect, type Page, test } from "@playwright/test";
import { TEST_PLAYERS, TEST_SPECTATOR } from "./fixtures";
import { makeFriends, playerPage, resetFriends, resetTestPlayers, spectatorPage } from "./helpers";

const panel = (page: Page) => page.getByRole("dialog", { name: "Amis" });
const friendRow = (page: Page, username: string) => panel(page).locator(`[data-friend="${username}"]`);

async function openFriends(page: Page) {
  await page.getByRole("button", { name: /^Amis/ }).click();
  await expect(panel(page)).toBeVisible();
}

test("amis : demande, présence, messages privés, défi, regarder le match d'un ami", async ({ browser, baseURL }) => {
  await resetTestPlayers(baseURL);
  await resetFriends();
  const one = await playerPage(browser, baseURL!, 0);
  const two = await playerPage(browser, baseURL!, 1);
  const [p1, p2] = [one.page, two.page];
  await p1.goto("/play");
  await p2.goto("/play");

  // Demande d'ami par pseudo, acceptée par l'autre joueur.
  await openFriends(p1);
  await panel(p1).getByLabel("Pseudo à ajouter").fill("testeur2");
  await panel(p1).getByRole("button", { name: "Envoyer la demande d'ami" }).click();
  await expect(p1.getByText("Demande envoyée.")).toBeVisible();
  await expect(panel(p1).getByRole("region", { name: "Demandes envoyées" })).toContainText("testeur2");

  await expect(p2.getByRole("button", { name: "Amis (1 nouveauté)" })).toBeVisible();
  await openFriends(p2);
  await panel(p2).getByRole("button", { name: "Accepter testeur1" }).click();

  // Présence : chacun voit l'autre en ligne (rond vert).
  await expect(friendRow(p1, "testeur2").locator("[data-presence]")).toHaveAttribute("data-presence", "ONLINE");
  await expect(friendRow(p1, "testeur2")).toContainText("En ligne");
  await expect(friendRow(p2, "testeur1")).toContainText("En ligne");

  // Messages privés : notification chez le destinataire (panneau fermé), qui ouvre la conversation d'un clic.
  await panel(p2).getByRole("button", { name: "Fermer" }).click();
  await expect(panel(p2)).toHaveCount(0);
  await friendRow(p1, "testeur2").getByRole("button", { name: "Discuter avec testeur2" }).click();
  await panel(p1).getByLabel("Votre message").fill("Salut, un duel ?");
  await panel(p1).getByLabel("Votre message").press("Enter");
  await expect(panel(p1).getByRole("log")).toContainText("Salut, un duel ?");
  await p2.getByRole("button", { name: /Message de testeur1/ }).click();
  await expect(panel(p2).getByRole("log")).toContainText("Salut, un duel ?");
  await panel(p2).getByLabel("Votre message").fill("Avec plaisir !");
  await panel(p2).getByLabel("Votre message").press("Enter");
  await expect(panel(p1).getByRole("log")).toContainText("Avec plaisir !");
  if (process.env.E2E_SCREENSHOTS) await p1.screenshot({ path: "test-results/amis-chat.png" });

  // Défi : accepté → les deux joueurs arrivent dans un match non classé.
  await panel(p1).getByRole("button", { name: "Retour à la liste d'amis" }).click();
  await friendRow(p1, "testeur2").getByRole("button", { name: "Défier testeur2" }).click();
  await expect(friendRow(p1, "testeur2")).toContainText("Défi envoyé");
  const challenge = p2.getByRole("alertdialog", { name: "Défi de testeur1" });
  await expect(challenge).toContainText("testeur1 vous défie !");
  if (process.env.E2E_SCREENSHOTS) await p2.screenshot({ path: "test-results/amis-defi.png" });
  await challenge.getByRole("button", { name: "Accepter" }).click();
  await Promise.all([p1.waitForURL(/\/match\//), p2.waitForURL(/\/match\//)]);
  expect(p1.url()).toBe(p2.url());
  await expect(panel(p1)).toHaveCount(0);
  for (const page of [p1, p2]) await expect(page.getByText("Duel non classé · Bo3")).toBeVisible();

  // Un ami de testeur1 le voit en match (rond orange) et peut regarder sa partie.
  await makeFriends(TEST_SPECTATOR, TEST_PLAYERS[0]);
  const viewer = await spectatorPage(browser, baseURL!);
  await viewer.page.goto("/");
  await openFriends(viewer.page);
  const row = friendRow(viewer.page, "testeur1");
  await expect(row.locator("[data-presence]")).toHaveAttribute("data-presence", "IN_MATCH");
  await expect(row).toContainText("En match");
  if (process.env.E2E_SCREENSHOTS) await viewer.page.screenshot({ path: "test-results/amis-liste.png" });
  await expect(row.getByRole("button", { name: "Défier testeur1" })).toHaveCount(0);
  await row.getByRole("link", { name: "Regarder le match de testeur1" }).click();
  await viewer.page.waitForURL(/\/watch\//);
  expect(viewer.page.url().split("/").pop()).toBe(p1.url().split("/").pop());
  await expect(viewer.page.getByText(/Spectateur · .* · Non classé/).filter({ visible: true })).toBeVisible();

  // Fin du match : testeur1 repasse « en ligne » chez son ami.
  await p1.getByRole("button", { name: "Je suis prêt" }).click();
  await p2.getByRole("button", { name: "Je suis prêt" }).click();
  await expect(p1.getByRole("heading", { name: "Duel en cours" })).toBeVisible();
  await p1.getByRole("button", { name: "Abandonner" }).click();
  await expect(p2.getByText("Victoire !")).toBeVisible();
  await viewer.page.goto("/");
  await openFriends(viewer.page);
  await expect(friendRow(viewer.page, "testeur1")).toContainText("En ligne");

  // Hors ligne (rond gris) quand il ferme son navigateur.
  await one.close();
  await expect(friendRow(viewer.page, "testeur1")).toContainText("Hors ligne");
  await expect(friendRow(viewer.page, "testeur1").locator("[data-presence]")).toHaveAttribute("data-presence", "OFFLINE");

  await Promise.all([two.close(), viewer.close()]);
  await resetFriends();
});
