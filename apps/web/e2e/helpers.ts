// Outils partagés des tests E2E : comptes de test, connexion, mise en relation des deux joueurs.

import { type Browser, type BrowserContext, expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { TEST_ADMIN, TEST_COMMANDER_PLAYERS, TEST_JUDGE, TEST_PLAYERS, TEST_SPECTATOR } from "./fixtures";

type TestPlayer = (typeof TEST_COMMANDER_PLAYERS)[number];

async function withDb<T>(fn: (db: Client) => Promise<T>) {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}

/** Appels aux judges restés ouverts sur des matchs terminés ou annulés directement en base (tests interrompus). */
const CLOSE_ORPHAN_CALLS = `UPDATE judge_call SET status = 'CLOSED', "closedAt" = now()
  WHERE status <> 'CLOSED' AND "matchId" IN (SELECT id FROM match WHERE status IN ('COMPLETED', 'CANCELLED'))`;

/** Crée un compte via l'API d'inscription s'il n'existe pas encore (email confirmé directement en base). */
type TestAccount = TestPlayer | typeof TEST_ADMIN | typeof TEST_JUDGE | typeof TEST_SPECTATOR;

async function ensureAccount(baseURL: string, account: TestAccount) {
  const exists = await withDb(async (db) => (await db.query(`SELECT 1 FROM "user" WHERE email = $1`, [account.email])).rowCount);
  if (!exists) {
    const response = await fetch(`${baseURL}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseURL },
      body: JSON.stringify({ ...account, name: account.username, displayUsername: account.username }),
    });
    expect(response.ok, `création du compte ${account.username}`).toBeTruthy();
  }
  await withDb((db) => db.query(`UPDATE "user" SET "emailVerified" = true WHERE email = $1`, [account.email]));
}

/** Annule tout match en cours des comptes de test et remet leurs cotes à 1500 (appariement immédiat). */
export async function resetTestPlayers(baseURL?: string) {
  if (baseURL) for (const player of TEST_PLAYERS) await ensureAccount(baseURL, player);
  await withDb(async (db) => {
    const emails = TEST_PLAYERS.map((p) => p.email);
    const { rows } = await db.query<{ id: string }>(`SELECT id FROM "user" WHERE email = ANY($1)`, [emails]);
    if (rows.length !== TEST_PLAYERS.length) throw new Error("Comptes de test manquants : créez-les via /register.");
    const ids = rows.map((r) => r.id);
    await db.query(
      `UPDATE match SET status = 'CANCELLED', "cancelReason" = 'ADMIN', "finishedAt" = now()
       WHERE status NOT IN ('COMPLETED', 'CANCELLED') AND ("player1Id" = ANY($1) OR "player2Id" = ANY($1))`,
      [ids],
    );
    await db.query(CLOSE_ORPHAN_CALLS);
    await db.query(
      `UPDATE "user" SET "queueBanUntil" = NULL, "emailVerified" = true,
              banned = false, "banReason" = NULL, "banExpires" = NULL, "allowSpectators" = true,
              "profilePrivate" = false, "equalCameraSize" = false
       WHERE id = ANY($1)`,
      [ids],
    );
    // Cotes remises à 1500 dans tous les formats (appariement immédiat), statistiques conservées.
    await db.query(`UPDATE player_rating SET rating = 1500, "ratingDeviation" = 350 WHERE "userId" = ANY($1)`, [ids]);
  });
}

/** Cote actuelle d'un compte de test. */
export async function ratingOf(player: TestPlayer, format = "YGO_STANDARD") {
  return withDb(async (db) => {
    const { rows } = await db.query<{ rating: number }>(
      `SELECT r.rating FROM player_rating r JOIN "user" u ON u.id = r."userId" WHERE u.email = $1 AND r.format = $2::"MatchFormat"`,
      [player.email, format],
    );
    return rows[0]?.rating ?? 1500;
  });
}

/** Crée (si besoin) le compte admin de test et lui donne le rôle admin. */
export async function ensureTestAdmin(baseURL: string) {
  await ensureAccount(baseURL, TEST_ADMIN);
  await withDb((db) => db.query(`UPDATE "user" SET role = 'admin' WHERE email = $1`, [TEST_ADMIN.email]));
}

/**
 * Navigateur isolé, connecté avec le compte judge de test (rôle « judge »).
 * `games` : jeux arbitrés (attribués d'ordinaire par la modération) ; vide = tous.
 */
export async function judgePage(browser: Browser, baseURL: string, games: ("YUGIOH" | "MAGIC")[] = []) {
  await ensureAccount(baseURL, TEST_JUDGE);
  await withDb((db) =>
    db.query(`UPDATE "user" SET role = 'judge', "judgeGames" = $2::"GameKind"[] WHERE email = $1`, [TEST_JUDGE.email, games]),
  );
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  return { page: await signedInPage(context, TEST_JUDGE, baseURL), close: () => context.close() };
}

/** Navigateur isolé, connecté avec le compte spectateur de test. */
export async function spectatorPage(browser: Browser, baseURL: string) {
  await ensureAccount(baseURL, TEST_SPECTATOR);
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  return { page: await signedInPage(context, TEST_SPECTATOR, baseURL), close: () => context.close() };
}

/** Navigateur isolé, connecté avec le compte admin de test. */
export async function adminPage(browser: Browser, baseURL: string) {
  await ensureTestAdmin(baseURL);
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  return { page: await signedInPage(context, TEST_ADMIN, baseURL), close: () => context.close() };
}

const signIn = (context: BrowserContext, player: { email: string; password: string }, baseURL: string) =>
  context.request.post("/api/auth/sign-in/email", {
    data: { email: player.email, password: player.password },
    headers: { origin: baseURL },
  });

async function signedInPage(context: BrowserContext, player: TestAccount, baseURL: string) {
  // En production, Better Auth limite les connexions par IP (3 / 10 s) : on attend le délai indiqué puis on réessaie.
  let response = await signIn(context, player, baseURL);
  for (let attempt = 0; response.status() === 429 && attempt < 6; attempt++) {
    const retryAfter = Number(response.headers()["x-retry-after"] ?? response.headers()["retry-after"] ?? 10);
    await new Promise((resolve) => setTimeout(resolve, (retryAfter + 1) * 1000));
    response = await signIn(context, player, baseURL);
  }
  expect(response.ok(), `connexion de ${player.username}`).toBeTruthy();
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.accept()); // confirmations (manche perdue, abandon…)
  page.on("console", (message) => {
    if (message.type() === "warning" || message.type() === "error") console.log(`[${player.username}] ${message.text()}`);
  });
  return page;
}

export type Duelists = { p1: Page; p2: Page; close: () => Promise<void> };

export type CommanderPod = { pages: Page[]; close: () => Promise<void> };

/**
 * Partie de Commander à `size` joueurs (testeur1 à testeur4) : matchs en cours annulés, jeu « Magic » choisi
 * (cookie), puis chacun entre dans la file à `size` joueurs. Les pages sont rangées dans l'ordre des comptes.
 */
export async function commanderPod(browser: Browser, baseURL: string, size: 2 | 3 | 4): Promise<CommanderPod> {
  const accounts = TEST_COMMANDER_PLAYERS.slice(0, size);
  for (const account of accounts) await ensureAccount(baseURL, account);
  await withDb(async (db) => {
    const { rows } = await db.query<{ id: string }>(`SELECT id FROM "user" WHERE email = ANY($1)`, [accounts.map((a) => a.email)]);
    const ids = rows.map((r) => r.id);
    await db.query(
      `UPDATE match SET status = 'CANCELLED', "cancelReason" = 'ADMIN', "finishedAt" = now()
       WHERE status NOT IN ('COMPLETED', 'CANCELLED') AND id IN (SELECT "matchId" FROM match_seat WHERE "userId" = ANY($1))`,
      [ids],
    );
    await db.query(CLOSE_ORPHAN_CALLS);
    await db.query(
      `UPDATE "user" SET "queueBanUntil" = NULL, banned = false, "allowSpectators" = true, "equalCameraSize" = false WHERE id = ANY($1)`,
      [ids],
    );
  });
  const host = new URL(baseURL).hostname;
  const contexts = await Promise.all(accounts.map(() => browser.newContext({ baseURL, ignoreHTTPSErrors: true })));
  for (const context of contexts) {
    await context.addCookies([
      { name: "game", value: "MAGIC", domain: host, path: "/" },
      { name: "format", value: "MTG_COMMANDER", domain: host, path: "/" },
    ]);
  }
  const pages: Page[] = [];
  for (const [i, account] of accounts.entries()) pages.push(await signedInPage(contexts[i], account, baseURL));
  for (const page of pages) {
    await page.goto("/play");
    await page.getByRole("button", { name: `${size} joueurs`, exact: true }).click();
  }
  await Promise.all(pages.map((page) => page.waitForURL(/\/match\//)));
  expect(new Set(pages.map((p) => p.url())).size).toBe(1);
  return { pages, close: async () => void (await Promise.all(contexts.map((c) => c.close()))) };
}

/** Tous les joueurs se déclarent prêts : la partie commence. */
export async function readyAll({ pages }: CommanderPod) {
  for (const page of pages) await page.getByRole("button", { name: "Je suis prêt" }).click();
  for (const page of pages) await expect(page.getByRole("heading", { name: "Partie en cours" })).toBeVisible();
}

/** Nombre de vidéos en lecture dans la page (salle d'un joueur : adversaires + sa propre caméra). */
export async function playingVideos(page: Page) {
  return page.locator("video").evaluateAll((videos) =>
    videos.filter((v) => (v as HTMLVideoElement).videoWidth > 0 && !(v as HTMLVideoElement).paused).length,
  );
}

/** Navigateur isolé, connecté avec l'un des deux comptes joueurs de test. */
export async function playerPage(browser: Browser, baseURL: string, index: 0 | 1) {
  await ensureAccount(baseURL, TEST_PLAYERS[index]);
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  return { page: await signedInPage(context, TEST_PLAYERS[index], baseURL), close: () => context.close() };
}

/** Supprime amitiés et messages privés des comptes de test. */
export async function resetFriends() {
  await withDb(async (db) => {
    const emails = [...TEST_PLAYERS, TEST_SPECTATOR].map((p) => p.email);
    const { rows } = await db.query<{ id: string }>(`SELECT id FROM "user" WHERE email = ANY($1)`, [emails]);
    const ids = rows.map((r) => r.id);
    await db.query(`DELETE FROM direct_message WHERE "senderId" = ANY($1) OR "recipientId" = ANY($1)`, [ids]);
    await db.query(`DELETE FROM friendship WHERE "requesterId" = ANY($1) OR "addresseeId" = ANY($1)`, [ids]);
  });
}

/** Rend deux comptes de test amis directement en base. */
export async function makeFriends(a: TestAccount, b: TestAccount) {
  await withDb(async (db) => {
    const { rows } = await db.query<{ id: string; email: string }>(`SELECT id, email FROM "user" WHERE email = ANY($1)`, [[a.email, b.email]]);
    const id = (email: string) => rows.find((r) => r.email === email)!.id;
    await db.query(
      `INSERT INTO friendship (id, "requesterId", "addresseeId", status, "acceptedAt") VALUES ($1, $2, $3, 'ACCEPTED', now())`,
      [`e2e-${Date.now()}`, id(a.email), id(b.email)],
    );
  });
}

type LadderSnapshot = { season: number; ratings: string };

/**
 * Sauvegarde le classement de Yu-Gi-Oh! Standard (cotes, saison en cours) avant un test de fin de saison,
 * pour remettre la base de développement en l'état ensuite. Les litiges ouverts sont annulés
 * (ils empêcheraient de terminer la saison).
 */
export async function snapshotLadder(): Promise<LadderSnapshot> {
  return withDb(async (db) => {
    await db.query(`UPDATE match SET status = 'CANCELLED', "cancelReason" = 'ADMIN', "finishedAt" = now() WHERE status = 'DISPUTED'`);
    const season = await db.query<{ number: number }>(`SELECT max(number) AS number FROM season WHERE format = 'YGO_STANDARD'`);
    const ratings = await db.query<{ json: string }>(
      `SELECT coalesce(json_agg(r), '[]')::text AS json FROM player_rating r WHERE format = 'YGO_STANDARD'`,
    );
    return { season: season.rows[0].number, ratings: ratings.rows[0].json };
  });
}

export async function restoreLadder(snapshot: LadderSnapshot) {
  await withDb(async (db) => {
    await db.query(`DELETE FROM season WHERE format = 'YGO_STANDARD' AND number > $1`, [snapshot.season]);
    await db.query(`DELETE FROM season_standing WHERE format = 'YGO_STANDARD' AND "seasonNumber" = $1`, [snapshot.season]);
    await db.query(`UPDATE season SET "endedAt" = NULL WHERE format = 'YGO_STANDARD' AND number = $1`, [snapshot.season]);
    await db.query(`DELETE FROM player_rating WHERE format = 'YGO_STANDARD'`);
    await db.query(
      `INSERT INTO player_rating ("userId", format, rating, "ratingDeviation", volatility, "matchesPlayed", wins, losses, "lastMatchAt")
       SELECT s."userId", 'YGO_STANDARD', s.rating, s."ratingDeviation", s.volatility, s."matchesPlayed", s.wins, s.losses, s."lastMatchAt"
       FROM json_to_recordset($1::json) AS s("userId" text, rating float8, "ratingDeviation" float8, volatility float8,
         "matchesPlayed" int, wins int, losses int, "lastMatchAt" timestamp)
       WHERE EXISTS (SELECT 1 FROM "user" u WHERE u.id = s."userId")`,
      [snapshot.ratings],
    );
  });
}

/** Compte jetable (pseudo et mot de passe modifiables par le test), supprimé par `remove`. */
export async function temporaryAccount(browser: Browser, baseURL: string) {
  const tag = Date.now().toString(36);
  const account = { username: `tmp_${tag}`, email: `tmp-${tag}@example.test`, password: "DuelTest-2026!" };
  await ensureAccount(baseURL, account as unknown as TestAccount);
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const page = await signedInPage(context, account as unknown as TestAccount, baseURL);
  return {
    page,
    account,
    close: () => context.close(),
    remove: () => withDb((db) => db.query(`DELETE FROM "user" WHERE email = $1`, [account.email])),
  };
}

/** Retire un mot ajouté à la liste des mots interdits. */
export async function removeForbiddenWord(word: string) {
  await withDb((db) => db.query(`DELETE FROM forbidden_word WHERE word = $1`, [word]));
}

/** Connecte les deux comptes de test dans deux navigateurs isolés et les fait apparier par le matchmaking. */
/** `format` : format 1 contre 1 choisi dans l'en-tête (cookies), Yu-Gi-Oh! Standard par défaut. */
export async function matchDuelists(
  browser: Browser,
  baseURL: string,
  { ranked = true, format }: { ranked?: boolean; format?: { game: "YUGIOH" | "MAGIC"; id: string } } = {},
): Promise<Duelists> {
  await resetTestPlayers(baseURL);
  // ignoreHTTPSErrors : certificat local de Caddy lors du test de la pile de production sur « localhost ».
  const contexts = await Promise.all([
    browser.newContext({ baseURL, ignoreHTTPSErrors: true }),
    browser.newContext({ baseURL, ignoreHTTPSErrors: true }),
  ]);
  if (format) {
    const domain = new URL(baseURL).hostname;
    for (const context of contexts) {
      await context.addCookies([
        { name: "game", value: format.game, domain, path: "/" },
        { name: "format", value: format.id, domain, path: "/" },
      ]);
    }
  }
  const p1 = await signedInPage(contexts[0], TEST_PLAYERS[0], baseURL);
  const p2 = await signedInPage(contexts[1], TEST_PLAYERS[1], baseURL);

  for (const page of [p1, p2]) {
    await page.goto("/play");
    await page.getByRole("button", { name: ranked ? "Duel classé" : "Duel non classé" }).click();
  }
  await Promise.all([p1.waitForURL(/\/match\//), p2.waitForURL(/\/match\//)]);
  expect(p1.url()).toBe(p2.url());

  return { p1, p2, close: async () => void (await Promise.all(contexts.map((c) => c.close()))) };
}

/** Les deux joueurs se déclarent prêts (dès que leur caméra est active) : le duel commence. */
export async function readyBoth({ p1, p2 }: Duelists) {
  for (const page of [p1, p2]) await page.getByRole("button", { name: "Je suis prêt" }).click();
  for (const page of [p1, p2]) await expect(page.getByRole("heading", { name: "Duel en cours" })).toBeVisible();
}

/** Déclare une victoire via la boîte de dialogue (le score est pré-rempli si les manches ont été saisies). */
export async function declareVictory(page: Page, score?: "2-0" | "2-1") {
  await page.getByRole("button", { name: "Déclarer ma victoire" }).click();
  if (score) await page.getByRole("button", { name: score.replace("-", " - ") }).click();
  await page.getByRole("button", { name: "Moi" }).click();
  await page.getByRole("button", { name: "Valider" }).click();
}

/** État de la vidéo distante (premier <video> de la salle), détaillé pour diagnostiquer un échec. */
export async function remoteVideo(page: Page) {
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

export async function expectRemoteVideoPlaying(page: Page, message = "vidéo de l'adversaire") {
  await expect.poll(async () => JSON.stringify(await remoteVideo(page)), { message }).toContain('"playing":true');
}

/** Variation de cote affichée sur l'écran de fin (ex. « +87 » → 87). */
export async function shownRatingDelta(page: Page) {
  return Number(await page.getByLabel(/^Variation de cote/).getAttribute("data-delta"));
}
