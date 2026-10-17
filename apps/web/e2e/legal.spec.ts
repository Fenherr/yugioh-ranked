// Pages légales, acceptation des conditions à l'inscription et suppression de compte (RGPD).

import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("pied de page : mentions légales, CGU, confidentialité et cookies", async ({ page }) => {
  await page.goto("/");
  const footer = page.getByRole("navigation", { name: "Informations légales" });
  const pages: [string, RegExp, string][] = [
    ["Mentions légales", /\/mentions-legales$/, "Hostinger International Limited"],
    ["Conditions d'utilisation", /\/cgu$/, "filmer votre terrain de jeu Yu-Gi-Oh!"],
    ["Confidentialité", /\/confidentialite$/, "Aucune image ni aucun son n'est enregistré"],
    ["Cookies", /\/cookies$/, "aucun cookie publicitaire, de mesure d'audience ou de réseau social"],
  ];
  for (const [label, url, content] of pages) {
    await footer.getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(url);
    await expect(page.getByText(content).first()).toBeVisible();
  }
  await expect(page.getByText(/Glicko/)).toHaveCount(0);
});

test("l'inscription exige d'accepter les conditions (15 ans ou plus)", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Pseudo").fill(`cgu${Date.now() % 100000}`);
  await page.getByLabel("Email").fill(`cgu-${randomUUID().slice(0, 8)}@example.test`);
  await page.getByLabel("Mot de passe", { exact: true }).fill("DuelTest-2026!");
  await page.getByLabel("Confirmer le mot de passe").fill("DuelTest-2026!");
  const terms = page.getByRole("checkbox", { name: /J'ai 15 ans ou plus et j'accepte/ });
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  // Case non cochée : le navigateur bloque l'envoi du formulaire.
  expect(await terms.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
  await expect(page.getByText("Vérifiez votre boîte mail")).toHaveCount(0);
});

test("suppression de compte : données effacées, connexion impossible, profil retiré", async ({ page, baseURL }) => {
  const tag = randomUUID().slice(0, 8);
  const account = { email: `suppr-${tag}@example.test`, password: "DuelTest-2026!", username: `suppr${tag}` };
  const signUp = await page.request.post("/api/auth/sign-up/email", {
    data: { ...account, name: account.username, displayUsername: account.username },
    headers: { origin: baseURL! },
  });
  expect(signUp.ok()).toBeTruthy();
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query(`UPDATE "user" SET "emailVerified" = true WHERE email = $1`, [account.email]);
    const login = await page.request.post("/api/auth/sign-in/email", {
      data: { email: account.email, password: account.password },
      headers: { origin: baseURL! },
    });
    expect(login.ok()).toBeTruthy();

    await page.goto("/settings");
    const confirm = page.getByRole("button", { name: "Supprimer définitivement" });
    // Clic refait tant que le formulaire ne s'ouvre pas : avant l'hydratation de la page, un clic est perdu.
    await expect(async () => {
      await page.getByRole("button", { name: "Supprimer mon compte" }).click({ timeout: 2_000 });
      await expect(confirm).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(confirm).toBeDisabled();
    await page.getByLabel("Pseudo de confirmation").fill(account.username);
    await confirm.click();
    await expect(page).toHaveURL(`${baseURL}/`);

    // En base : plus d'email ni de pseudo, ni de mot de passe ni de session.
    const { rows } = await db.query(
      `SELECT u.email, u.username, u."displayUsername",
              (SELECT count(*) FROM account a WHERE a."userId" = u.id) AS accounts,
              (SELECT count(*) FROM session s WHERE s."userId" = u.id) AS sessions
       FROM "user" u WHERE u.email LIKE $1`,
      [`supprime-%@deleted.invalid`],
    );
    expect(rows.some((r) => r.email === account.email)).toBe(false);
    const { rowCount } = await db.query(`SELECT 1 FROM "user" WHERE email = $1 OR username = $2`, [account.email, account.username]);
    expect(rowCount).toBe(0);
    expect(rows.every((r) => r.username === null && Number(r.accounts) === 0 && Number(r.sessions) === 0)).toBe(true);

    // Reconnexion impossible, profil introuvable.
    const relogin = await page.request.post("/api/auth/sign-in/email", {
      data: { email: account.email, password: account.password },
      headers: { origin: baseURL! },
    });
    expect(relogin.ok()).toBe(false);
    await page.goto(`/profile/${account.username}`);
    await expect(page.getByRole("heading", { name: "Joueur introuvable" })).toBeVisible();
  } finally {
    await db.query(`DELETE FROM "user" WHERE email LIKE 'supprime-%@deleted.invalid' AND "createdAt" > now() - interval '1 hour' AND id NOT IN (SELECT "player1Id" FROM match UNION SELECT "player2Id" FROM match)`);
    await db.end();
  }
});
