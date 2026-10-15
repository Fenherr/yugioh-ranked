// Réglages du compte : changement de pseudo (mots interdits, disponibilité, délai) et de mot de passe ;
// liste des mots interdits gérée par l'admin. Utilise un compte jetable.

import { expect, type Locator, test } from "@playwright/test";
import { adminPage, removeForbiddenWord, temporaryAccount } from "./helpers";

test("changer de pseudo : mots interdits refusés, pseudo pris, puis un changement par mois", async ({ browser, baseURL }) => {
  const tmp = await temporaryAccount(browser, baseURL!);
  const { page } = tmp;
  try {
    await page.goto("/settings");
    const field = page.getByLabel("Pseudo", { exact: true });
    const submit = page.getByRole("button", { name: "Changer de pseudo" });
    await expect(field).toHaveValue(tmp.account.username);

    await field.fill("c0nn4rd_du_93");
    await submit.click();
    await expect(page.getByText("Ce pseudo contient un mot interdit.")).toBeVisible();
    await field.fill("Le_Moderateur");
    await submit.click();
    await expect(page.getByText("Ce pseudo contient un mot interdit.")).toBeVisible();
    await field.fill("testeur1");
    await submit.click();
    await expect(page.getByText("Ce pseudo est déjà pris.")).toBeVisible();

    const fresh = `Neo_${Date.now().toString(36)}`;
    await field.fill(fresh);
    await submit.click();
    await expect(page.getByText(`Vous vous appelez désormais ${fresh}.`)).toBeVisible();
    await expect(page.getByRole("banner").getByText(fresh)).toBeVisible();
    await expect(page.getByText(/Prochain changement possible le/)).toBeVisible();
    await field.fill(`${fresh}x`);
    await expect(submit).toBeDisabled();

    // Le profil suit le nouveau pseudo ; l'ancien est libéré.
    await page.goto(`/profile/${fresh.toLowerCase()}`);
    await expect(page.getByRole("heading", { name: new RegExp(fresh) })).toBeVisible();
    await page.goto(`/profile/${tmp.account.username}`);
    await expect(page.getByRole("heading", { name: "Joueur introuvable" })).toBeVisible();

    // L'API ne permet ni de changer le pseudo ni d'afficher un autre nom en contournant les Réglages.
    const bypass = await page.request.post("/api/auth/update-user", {
      data: { displayUsername: "Admin" },
      headers: { origin: baseURL! },
    });
    expect(bypass.status()).toBe(400);
    const rename = await page.request.post("/api/auth/update-user", {
      data: { username: "autre_nom_123" },
      headers: { origin: baseURL! },
    });
    expect(rename.status()).toBe(400);
  } finally {
    await tmp.close();
    await tmp.remove();
  }
});

test("changer de mot de passe : ancien mot de passe vérifié, nouveau utilisable", async ({ browser, baseURL }) => {
  const tmp = await temporaryAccount(browser, baseURL!);
  const { page } = tmp;
  try {
    await page.goto("/settings");
    await page.getByLabel("Mot de passe actuel").fill("mauvais-mot-de-passe");
    await page.getByLabel("Nouveau mot de passe").fill("NouveauSecret-2026");
    await page.getByLabel("Confirmer le mot de passe").fill("NouveauSecret-2026");
    await page.getByRole("button", { name: "Changer le mot de passe" }).click();
    await expect(page.getByText("Mot de passe actuel incorrect.")).toBeVisible();

    await page.getByLabel("Mot de passe actuel").fill(tmp.account.password);
    await page.getByLabel("Nouveau mot de passe").fill("NouveauSecret-2026");
    await page.getByLabel("Confirmer le mot de passe").fill("NouveauSecret-2026");
    await page.getByRole("button", { name: "Changer le mot de passe" }).click();
    await expect(page.getByText("Mot de passe modifié.", { exact: false })).toBeVisible();

    const signIn = (password: string) =>
      page.request.post("/api/auth/sign-in/email", { data: { email: tmp.account.email, password }, headers: { origin: baseURL! } });
    expect((await signIn(tmp.account.password)).status()).toBe(401);
    expect((await signIn("NouveauSecret-2026")).ok()).toBeTruthy();
  } finally {
    await tmp.close();
    await tmp.remove();
  }
});

/**
 * Champ contrôlé : au démarrage à froid du serveur de dev, la page peut rester non interactive (saisie
 * ignorée pendant les recompilations) ; on recharge alors la page et on refait la saisie.
 */
async function fillUntilEnabled(field: Locator, value: string, button: Locator) {
  await expect(async () => {
    await field.fill(value);
    try {
      await expect(button).toBeEnabled({ timeout: 2_000 });
    } catch (error) {
      await field.page().reload();
      throw error;
    }
  }).toPass({ timeout: 60_000 });
}

test("l'admin ajoute un mot interdit : refusé à l'inscription, testable, puis retiré", async ({ browser, baseURL }) => {
  const word = "dragonnoir";
  await removeForbiddenWord(word);
  const admin = await adminPage(browser, baseURL!);
  const { page } = admin;
  try {
    await page.goto("/admin/words");
    const add = page.getByRole("button", { name: "Ajouter" });
    await fillUntilEnabled(page.getByLabel("Pseudo à tester"), "Le_DragonNoir", page.getByRole("button", { name: "Tester" }));
    await page.getByRole("button", { name: "Tester" }).click();
    await expect(page.getByRole("status")).toHaveText("Accepté.");

    await fillUntilEnabled(page.getByLabel("Mot à interdire"), "DragonNoir", add);
    await add.click();
    await expect(page.getByText("« dragonnoir » est désormais interdit dans les pseudos.")).toBeVisible();
    await page.getByRole("button", { name: "Tester" }).click();
    await expect(page.getByRole("status")).toHaveText("Refusé : contient « dragonnoir ».");

    // Un mot de la liste intégrée n'est pas ajouté en double.
    await fillUntilEnabled(page.getByLabel("Mot à interdire"), "Konami", add);
    await add.click();
    await expect(page.getByText("Ce mot fait déjà partie de la liste intégrée.")).toBeVisible();

    // Inscription refusée avec ce mot.
    const tag = Date.now().toString(36);
    const signUp = await page.request.post("/api/auth/sign-up/email", {
      data: { email: `dn-${tag}@example.test`, password: "DuelTest-2026!", name: "x", username: `xDrag0nNoir${tag}` },
      headers: { origin: baseURL! },
    });
    expect(signUp.status()).toBe(400);
    expect((await signUp.json()).code).toBe("INVALID_USERNAME");

    await page.getByRole("region", { name: "Mots ajoutés" }).getByRole("listitem").filter({ hasText: word }).getByRole("button", { name: "Retirer" }).click();
    await expect(page.getByText("Mot retiré de la liste.")).toBeVisible();
  } finally {
    await admin.close();
    await removeForbiddenWord(word);
  }
});
