// Langue de l'interface : détection par le navigateur, choix mémorisé, pages légales restées en français.

import { expect, test } from "@playwright/test";

test("langue détectée d'après le navigateur, puis choisie dans le pied de page", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, locale: "de-DE", ignoreHTTPSErrors: true });
  const page = await context.newPage();

  // Navigateur en allemand : interface en allemand, adresse inchangée (pas de préfixe de langue).
  await page.goto("/leaderboard");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.getByRole("heading", { name: "Rangliste" })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/leaderboard");

  // Choix de l'italien : mémorisé pour les pages suivantes.
  await page.getByRole("combobox", { name: "Sprache" }).selectOption("it");
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await expect(page.getByRole("heading", { name: "Classifica" })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Gioca ora" })).toBeVisible();

  // Pages légales : texte français qui fait foi, avec un avertissement traduit.
  await page.goto("/cgu");
  await expect(page.getByRole("note")).toHaveText("Questa pagina è disponibile solo in francese; fa fede la versione francese.");
  await expect(page.getByRole("heading", { name: "Conditions générales d'utilisation" })).toBeVisible();

  // Adresse inconnue : page 404 du site, dans la langue choisie.
  await page.goto("/nexiste-pas");
  await expect(page.getByRole("heading", { name: "Pagina non trovata" })).toBeVisible();

  // Retour au français.
  await page.getByRole("combobox", { name: "Lingua" }).selectOption("fr");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByRole("heading", { name: "Page introuvable" })).toBeVisible();

  await context.close();
});
