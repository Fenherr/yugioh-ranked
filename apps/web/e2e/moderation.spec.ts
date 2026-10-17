// Modération : rôle de modérateur donné par l'admin seulement ; jeux des judges attribués par les modérateurs.

import { expect, test } from "@playwright/test";
import { TEST_JUDGE } from "./fixtures";
import { adminPage, judgePage, temporaryAccount } from "./helpers";

test("modérateur nommé par l'admin : attribue les jeux des judges, que le judge ne peut plus changer", async ({ browser, baseURL }) => {
  const admin = await adminPage(browser, baseURL!);
  const tmp = await temporaryAccount(browser, baseURL!);
  const judge = await judgePage(browser, baseURL!);
  try {
    // Un joueur n'a pas accès à la modération.
    await tmp.page.goto("/moderation");
    await expect(tmp.page).not.toHaveURL(/\/moderation/);

    // L'admin le nomme modérateur (Administration → Joueurs).
    await admin.page.goto(`/admin/players?q=${tmp.account.username}`);
    await admin.page.getByRole("button", { name: "Nommer modérateur" }).click();
    await expect(admin.page.getByText("Rôle de modérateur attribué.")).toBeVisible();

    // Le judge voit ses jeux sans pouvoir les modifier.
    await judge.page.goto("/judge");
    await expect(judge.page.getByLabel("Jeux que j'arbitre")).toContainText("Yu-Gi-Oh!, Magic");
    await expect(judge.page.getByRole("checkbox")).toHaveCount(0);
    await judge.page.goto("/moderation");
    await expect(judge.page).not.toHaveURL(/\/moderation/);

    // Le modérateur retire Yu-Gi-Oh! au judge.
    await tmp.page.goto("/moderation");
    await expect(tmp.page.getByRole("heading", { name: "Modération", level: 1 })).toBeVisible();
    const yugioh = tmp.page.getByRole("checkbox", { name: `Yu-Gi-Oh! pour ${TEST_JUDGE.username}` });
    await expect(yugioh).toBeChecked();
    await yugioh.uncheck();
    await expect(tmp.page.getByText(`Jeux de ${TEST_JUDGE.username} enregistrés.`)).toBeVisible();
    if (process.env.E2E_SCREENSHOTS) await tmp.page.screenshot({ path: "test-results/moderation.png" });

    await judge.page.goto("/judge");
    await expect(judge.page.getByLabel("Jeux que j'arbitre")).toContainText("Magic");
    await expect(judge.page.getByLabel("Jeux que j'arbitre")).not.toContainText("Yu-Gi-Oh!");

    // Rôle retiré : plus d'accès à la modération.
    await admin.page.reload();
    await admin.page.getByRole("button", { name: "Retirer modérateur" }).click();
    await expect(admin.page.getByText("Rôle de modérateur retiré.")).toBeVisible();
    await tmp.page.goto("/moderation");
    await expect(tmp.page).not.toHaveURL(/\/moderation/);
  } finally {
    await Promise.all([admin.close(), judge.close(), tmp.close()]);
    await tmp.remove();
  }
});
