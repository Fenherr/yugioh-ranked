// Duel complet entre deux navigateurs : matchmaking, webcams WebRTC, micro, PV, manches, déclaration.
// Prérequis : services Docker lancés et comptes de test existants (voir fixtures.ts).

import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { Client } from "pg";
import { TEST_PLAYERS } from "./fixtures";

async function resetTestPlayers() {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const emails = TEST_PLAYERS.map((p) => p.email);
    const { rows } = await db.query<{ id: string }>(`SELECT id FROM "user" WHERE email = ANY($1)`, [emails]);
    if (rows.length !== TEST_PLAYERS.length) throw new Error("Comptes de test manquants : créez-les via /register.");
    const ids = rows.map((r) => r.id);
    // Annule tout match en cours et remet des cotes proches pour un appariement immédiat.
    await db.query(
      `UPDATE match SET status = 'CANCELLED', "cancelReason" = 'ADMIN', "finishedAt" = now()
       WHERE status NOT IN ('COMPLETED', 'CANCELLED') AND ("player1Id" = ANY($1) OR "player2Id" = ANY($1))`,
      [ids],
    );
    await db.query(`UPDATE "user" SET rating = 1500, "queueBanUntil" = NULL, "emailVerified" = true WHERE id = ANY($1)`, [ids]);
  } finally {
    await db.end();
  }
}

async function signedInPage(context: BrowserContext, player: (typeof TEST_PLAYERS)[number]) {
  const response = await context.request.post("/api/auth/sign-in/email", {
    data: { email: player.email, password: player.password },
    headers: { origin: "http://localhost:3000" },
  });
  expect(response.ok(), `connexion de ${player.username}`).toBeTruthy();
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.accept()); // confirmations (manche perdue…)
  page.on("console", (message) => {
    if (message.type() === "warning" || message.type() === "error") console.log(`[${player.username}] ${message.text()}`);
  });
  return page;
}

/** État de la vidéo distante (premier <video> de la salle) : détaillé pour diagnostiquer un échec. */
async function remoteVideo(page: Page) {
  return page
    .locator("video")
    .first()
    .evaluate((video: HTMLVideoElement) => ({
      playing: video.videoWidth > 0 && !video.paused,
      paused: video.paused,
      readyState: video.readyState,
      tracks: ((video.srcObject as MediaStream | null)?.getTracks() ?? []).map((t) => `${t.kind}:${t.readyState}`),
      overlay: video.parentElement?.innerText.slice(0, 80) ?? "",
    }));
}

const normalize = (text: string | null) => (text ?? "").replace(/\s/g, "");

test("duel complet entre deux joueurs avec webcams et PV", async ({ browser }) => {
  await resetTestPlayers();
  const [ctx1, ctx2] = await Promise.all([browser.newContext(), browser.newContext()]);
  const p1 = await signedInPage(ctx1, TEST_PLAYERS[0]);
  const p2 = await signedInPage(ctx2, TEST_PLAYERS[1]);

  // ─── Matchmaking ───────────────────────────────────────────────
  for (const page of [p1, p2]) {
    await page.goto("/play");
    await page.getByRole("button", { name: "Chercher un duel" }).click();
  }
  await Promise.all([p1.waitForURL(/\/match\//), p2.waitForURL(/\/match\//)]);
  expect(p1.url()).toBe(p2.url());

  // ─── Webcams : chaque joueur voit le flux de l'autre ───────────
  for (const page of [p1, p2]) {
    await expect(page.getByRole("button", { name: "Je suis prêt" })).toBeEnabled();
    await expect.poll(async () => JSON.stringify(await remoteVideo(page)), { message: "vidéo de l'adversaire" }).toContain('"playing":true');
  }

  // ─── Micro coupé : l'adversaire le voit ────────────────────────
  await p1.keyboard.press("m");
  await expect(p1.getByRole("button", { name: "Micro coupé" })).toBeVisible();
  await expect(p2.getByLabel("Micro coupé")).toBeVisible();
  await p1.keyboard.press("m");
  await expect(p2.getByLabel("Micro coupé")).toHaveCount(0);

  // ─── Prêts : le chrono démarre ─────────────────────────────────
  await p1.getByRole("button", { name: "Je suis prêt" }).click();
  await p2.getByRole("button", { name: "Je suis prêt" }).click();
  for (const page of [p1, p2]) await expect(page.getByRole("heading", { name: "Duel en cours" })).toBeVisible();

  // ─── PV : le joueur 1 encaisse 1500, le joueur 2 le voit ───────
  await p1.getByLabel("Montant de PV").fill("1500");
  await p1.getByLabel("Montant de PV").press("Enter");
  await expect.poll(async () => normalize(await p2.getByText(/^PV de /).locator("..").textContent())).toContain("6500");

  // Captures de la salle (E2E_SCREENSHOTS=1) pour vérifier la mise en page.
  if (process.env.E2E_SCREENSHOTS) {
    await p2.setViewportSize({ width: 1440, height: 1100 });
    await p2.screenshot({ path: "test-results/salle-desktop.png", fullPage: true });
    await p1.setViewportSize({ width: 390, height: 844 });
    await p1.screenshot({ path: "test-results/salle-mobile.png", fullPage: true });
  }

  // ─── Rechargement de page en plein match : tout se reconnecte ──
  await p2.reload();
  await expect(p2.getByRole("heading", { name: "Duel en cours" })).toBeVisible();
  for (const page of [p1, p2]) {
    await expect.poll(async () => JSON.stringify(await remoteVideo(page)), { message: "vidéo après rechargement" }).toContain('"playing":true');
  }
  await expect.poll(async () => normalize(await p2.getByText(/^PV de /).locator("..").textContent())).toContain("6500");

  // ─── Manches : le joueur 1 perd deux manches ───────────────────
  await p1.getByRole("button", { name: "J'ai perdu la manche" }).click();
  await expect(p1.getByText("Manche 2")).toBeVisible();
  await expect(p2.getByText("Manche 2")).toBeVisible();
  await p1.getByRole("button", { name: "J'ai perdu la manche" }).click();
  await expect(p2.getByText("Vous remportez le Bo3 2-0 !")).toBeVisible();

  // ─── Déclaration (score pré-rempli) puis confirmation ──────────
  await p2.getByRole("button", { name: "Déclarer ma victoire" }).click();
  await p2.getByRole("button", { name: "Moi" }).click();
  await p2.getByRole("button", { name: "Valider" }).click();
  await p1.getByRole("button", { name: "Confirmer" }).click();

  await expect(p2.getByText("Victoire !")).toBeVisible();
  await expect(p1.getByText("Défaite", { exact: true })).toBeVisible();
  // Fin du match : les caméras sont libérées.
  await expect(p1.locator("video")).toHaveCount(0);

  await Promise.all([ctx1.close(), ctx2.close()]);
});
