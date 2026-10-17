// Test d'intégration : vrais clients Socket.IO contre le serveur, avec PostgreSQL et Redis (docker compose).
// Les durées sont raccourcies pour que les minuteurs se déclenchent en quelques secondes.

import { randomUUID } from "node:crypto";
import { prisma } from "@ygo/db";
import type { AnyMatch, ClientToServerEvents, CommanderMatch, JudgeCallSummary, PublicMatch, QueueMode, ServerToClientEvents } from "@ygo/shared";
import { type FormatId, MAX_SPECTATORS } from "@ygo/shared";
import { io as connectClient, type Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRealtimeServer } from "../src/app.ts";
import type { Authenticator } from "../src/auth.ts";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const PHASE_MS = 1_500;
const INTERNAL_SECRET = "secret-interne-de-test";
const RUN_ID = randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const clients: Client[] = [];

// Authentification factice : le cookie porte directement l'id utilisateur.
const fakeAuth: Authenticator = async (cookie) => {
  const id = /test-user=([^;]+)/.exec(cookie)?.[1];
  return id ? { id } : null;
};

let server: Awaited<ReturnType<typeof createRealtimeServer>>;
let url: string;

beforeAll(async () => {
  server = await createRealtimeServer(
    {
      port: 0,
      webUrl: "http://localhost:3000",
      authUrl: "http://localhost:3000",
      redisUrl: process.env.REDIS_URL!,
      redisPrefix: `test-${RUN_ID}`,
      timings: { readyCheck: PHASE_MS, match: PHASE_MS, resultEntry: PHASE_MS, confirmation: PHASE_MS },
      matchmakingTickMs: 100,
      turn: { stunUrls: ["stun:stun.example.test:3478"], turnUrls: ["turn:turn.example.test:3478"], turnSecret: "secret", ttlSeconds: 60 },
      internalSecret: INTERNAL_SECRET,
    },
    fakeAuth,
  );
  url = `http://localhost:${await server.listen()}`;
});

afterAll(async () => {
  clients.forEach((c) => c.disconnect());
  await prisma.match.deleteMany({
    where: { OR: [{ player1Id: { in: createdUserIds } }, { player2Id: { in: createdUserIds } }] },
  });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await server.timers.obliterate();
  await server.queue.clear();
  await server.close();
});

async function createPlayer(overrides: { rating?: number; username?: string | null; role?: string } = {}) {
  const id = randomUUID();
  const tag = `${RUN_ID}-${id.slice(0, 8)}`;
  await prisma.user.create({
    data: {
      id,
      name: tag,
      email: `${tag}@example.test`,
      emailVerified: true,
      username: overrides.username === undefined ? `t${tag}` : overrides.username,
      role: overrides.role ?? "user",
      // Cote de départ en Yu-Gi-Oh! Standard (format des files classées de ces tests).
      ...(overrides.rating !== undefined && { ratings: { create: { format: "YGO_STANDARD", rating: overrides.rating } } }),
    },
  });
  createdUserIds.push(id);
  return id;
}

async function connect(userId: string): Promise<Client> {
  const client: Client = connectClient(url, { extraHeaders: { cookie: `test-user=${userId}` }, transports: ["websocket"] });
  clients.push(client);
  await new Promise<void>((resolve, reject) => {
    client.once("connect", resolve);
    client.once("connect_error", reject);
  });
  return client;
}

/** Attend un état du match vérifiant `predicate` (duel Yu-Gi-Oh! par défaut, `CommanderMatch` en Commander). */
function waitForState<M extends AnyMatch = PublicMatch>(client: Client, predicate: (m: M) => boolean, timeoutMs = 6_000) {
  return new Promise<M>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("état attendu non reçu")), timeoutMs);
    const listener = (match: AnyMatch) => {
      if (!predicate(match as M)) return;
      clearTimeout(timer);
      client.off("match:state", listener);
      resolve(match as M);
    };
    client.on("match:state", listener);
  });
}

/** Deux joueurs entrent en file, sont appariés et rejoignent la salle du match. */
async function matchTwoPlayers(ratings: [number, number] = [1500, 1500], mode: QueueMode = "YGO_STANDARD:RANKED") {
  const ids = [await createPlayer({ rating: ratings[0] }), await createPlayer({ rating: ratings[1] })];
  const [a, b] = await Promise.all(ids.map(connect));
  const found = Promise.all(
    [a, b].map((c) => new Promise<string>((resolve) => c.once("match:found", ({ matchId }) => resolve(matchId)))),
  );
  expect(await a.emitWithAck("queue:join", { mode })).toMatchObject({ ok: true, data: { inQueue: true, mode } });
  expect(await b.emitWithAck("queue:join", { mode })).toMatchObject({ ok: true, data: { inQueue: true, mode } });
  const [matchIdA, matchIdB] = await found;
  expect(matchIdA).toBe(matchIdB);

  const joined = await a.emitWithAck("match:join", { matchId: matchIdA });
  await b.emitWithAck("match:join", { matchId: matchIdA });
  if (!joined.ok) throw new Error(joined.error);
  // Les clients sont rangés dans l'ordre player1 / player2 du match.
  const [p1, p2] = joined.data.players[0].id === ids[0] ? [a, b] : [b, a];
  return { matchId: matchIdA, p1, p2, p1Id: joined.data.players[0].id, p2Id: joined.data.players[1].id, match: joined.data };
}

async function readyBoth(matchId: string, p1: Client, p2: Client) {
  const started = waitForState(p1, (m) => m.status === "IN_PROGRESS");
  expect(await p1.emitWithAck("match:ready", { matchId })).toEqual({ ok: true });
  expect(await p2.emitWithAck("match:ready", { matchId })).toEqual({ ok: true });
  return started;
}

/** Cote et statistiques d'un joueur dans un format (valeurs de départ s'il n'y a pas encore joué). */
const ratingOf = async (id: string, format: FormatId = "YGO_STANDARD") =>
  (await prisma.playerRating.findUnique({
    where: { userId_format: { userId: id, format } },
    select: { rating: true, wins: true, losses: true, matchesPlayed: true },
  })) ?? { rating: 1500, wins: 0, losses: 0, matchesPlayed: 0 };

describe("flux complet d'un match", () => {
  it("connexion refusée sans session", async () => {
    const client: Client = connectClient(url, { transports: ["websocket"] });
    clients.push(client);
    const error = await new Promise<Error>((resolve) => client.once("connect_error", resolve));
    expect(error.message).toBe("UNAUTHORIZED");
  });

  it("matchmaking → prêt → victoire déclarée → confirmée → cotes mises à jour", async () => {
    const { matchId, p1, p2, p1Id, p2Id, match } = await matchTwoPlayers();
    expect(match.status).toBe("READY_CHECK");

    const started = await readyBoth(matchId, p1, p2);
    expect(started.endsAt).not.toBeNull();

    // Un joueur en match ne peut pas retourner en file.
    expect(await p1.emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" })).toMatchObject({ ok: false, error: "IN_MATCH" });

    const awaiting = waitForState(p2, (m) => m.status === "AWAITING_CONFIRMATION");
    expect(
      await p1.emitWithAck("match:declare", { matchId, claim: "WIN", score: "2-1", diceWinnerId: p2Id }),
    ).toEqual({ ok: true });
    expect((await awaiting).declaration).toMatchObject({ byId: p1Id, outcome: "P1_WIN", score: "2-1", diceWinnerId: p2Id });

    // Le déclarant ne peut pas confirmer lui-même.
    expect(await p1.emitWithAck("match:confirm", { matchId })).toMatchObject({ ok: false, error: "OWN_DECLARATION" });

    const completed = waitForState(p1, (m) => m.status === "COMPLETED");
    expect(await p2.emitWithAck("match:confirm", { matchId })).toEqual({ ok: true });
    const final = await completed;
    expect(final.outcome).toBe("P1_WIN");
    expect(final.ratingChanges).toHaveLength(2);

    const [winner, loser] = await Promise.all([ratingOf(p1Id), ratingOf(p2Id)]);
    expect(winner).toMatchObject({ wins: 1, losses: 0, matchesPlayed: 1 });
    expect(loser).toMatchObject({ wins: 0, losses: 1, matchesPlayed: 1 });
    expect(winner.rating).toBeGreaterThan(1500);
    expect(loser.rating).toBeLessThan(1500);
  });

  it("non classé : match complet sans aucune cote ni statistique modifiée", async () => {
    const { matchId, p1, p2, p1Id, p2Id, match } = await matchTwoPlayers([1500, 1500], "YGO_STANDARD:UNRANKED");
    expect(match.ranked).toBe(false);
    await readyBoth(matchId, p1, p2);
    await p1.emitWithAck("match:declare", { matchId, claim: "WIN", score: "2-0", diceWinnerId: p1Id });
    const completed = waitForState(p1, (m) => m.status === "COMPLETED");
    expect(await p2.emitWithAck("match:confirm", { matchId })).toEqual({ ok: true });
    const final = await completed;
    expect(final.outcome).toBe("P1_WIN");
    expect(final.ratingChanges).toEqual([]);
    expect(await ratingOf(p1Id)).toMatchObject({ rating: 1500, wins: 0, matchesPlayed: 0 });
    expect(await ratingOf(p2Id)).toMatchObject({ rating: 1500, losses: 0, matchesPlayed: 0 });
  });

  it("les files classée et non classée ne se mélangent pas", async () => {
    const [rankedId, unrankedId] = [await createPlayer(), await createPlayer()];
    const [ranked, unranked] = await Promise.all([connect(rankedId), connect(unrankedId)]);
    let found = false;
    ranked.once("match:found", () => (found = true));
    await ranked.emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" });
    await unranked.emitWithAck("queue:join", { mode: "YGO_STANDARD:UNRANKED" });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(found).toBe(false);
    // Changer de file retire de l'autre.
    expect(await ranked.emitWithAck("queue:join", { mode: "YGO_STANDARD:UNRANKED" })).toMatchObject({ ok: true });
    const matchId = await new Promise<string>((resolve) => ranked.once("match:found", ({ matchId }) => resolve(matchId)));
    const joined = await ranked.emitWithAck("match:join", { matchId });
    expect(joined.ok && joined.data.ranked).toBe(false);
    expect(await server.queue.status(rankedId)).toEqual({ inQueue: false });
  });

  it("ready check expiré → match annulé, aucune cote modifiée", async () => {
    const { matchId, p1, p2Id, p1Id } = await matchTwoPlayers();
    const cancelled = waitForState(p1, (m) => m.status === "CANCELLED");
    await p1.emitWithAck("match:ready", { matchId });
    const final = await cancelled;
    expect(final.cancelReason).toBe("READY_TIMEOUT");
    expect(final.ratingChanges).toEqual([]);
    expect(await ratingOf(p1Id)).toMatchObject({ rating: 1500, matchesPlayed: 0 });
    expect(await ratingOf(p2Id)).toMatchObject({ rating: 1500, matchesPlayed: 0 });
  });

  it("temps écoulé puis aucune saisie → défaite des deux joueurs", async () => {
    const { matchId, p1, p2, p1Id, p2Id } = await matchTwoPlayers();
    await readyBoth(matchId, p1, p2);

    const resultEntry = await waitForState(p1, (m) => m.status === "RESULT_ENTRY");
    expect(resultEntry.timeExpired).toBe(true);

    const final = await waitForState(p1, (m) => m.status === "COMPLETED");
    expect(final.outcome).toBe("DOUBLE_LOSS");
    const [a, b] = await Promise.all([ratingOf(p1Id), ratingOf(p2Id)]);
    expect(a).toMatchObject({ losses: 1, wins: 0 });
    expect(b).toMatchObject({ losses: 1, wins: 0 });
    expect(a.rating).toBeLessThan(1500);
    expect(b.rating).toBeLessThan(1500);
  });

  it("match terminé avant le chrono puis aucune saisie → annulé", async () => {
    const { matchId, p1, p2 } = await matchTwoPlayers();
    await readyBoth(matchId, p1, p2);
    expect(await p2.emitWithAck("match:finish", { matchId })).toEqual({ ok: true });
    const final = await waitForState(p1, (m) => m.status === "CANCELLED");
    expect(final.cancelReason).toBe("NO_RESULT");
  });

  it("déclaration sans réponse de l'adversaire → validée automatiquement", async () => {
    const { matchId, p1, p2, p2Id } = await matchTwoPlayers();
    await readyBoth(matchId, p1, p2);
    await p2.emitWithAck("match:declare", { matchId, claim: "WIN", score: "2-0", diceWinnerId: p2Id });
    const final = await waitForState(p1, (m) => m.status === "COMPLETED");
    expect(final.outcome).toBe("P2_WIN");
  });

  it("contestation → litige, sans changement de cote", async () => {
    const { matchId, p1, p2, p1Id } = await matchTwoPlayers();
    await readyBoth(matchId, p1, p2);
    await p1.emitWithAck("match:declare", { matchId, claim: "WIN", score: "2-0", diceWinnerId: p1Id });
    const disputed = waitForState(p1, (m) => m.status === "DISPUTED");
    expect(await p2.emitWithAck("match:dispute", { matchId })).toEqual({ ok: true });
    expect((await disputed).ratingChanges).toEqual([]);
    expect(await ratingOf(p1Id)).toMatchObject({ matchesPlayed: 0 });
  });

  it("abandon → victoire immédiate de l'adversaire", async () => {
    const { matchId, p1, p2 } = await matchTwoPlayers();
    await readyBoth(matchId, p1, p2);
    const completed = waitForState(p2, (m) => m.status === "COMPLETED");
    expect(await p1.emitWithAck("match:concede", { matchId })).toEqual({ ok: true });
    expect(await completed).toMatchObject({ outcome: "P2_WIN", conceded: true });
  });

  it("un non-joueur peut regarder (spectateur) mais pas agir sur le match", async () => {
    const { matchId } = await matchTwoPlayers();
    const intruder = await connect(await createPlayer());
    expect(await intruder.emitWithAck("match:join", { matchId })).toMatchObject({ ok: true });
    expect(await intruder.emitWithAck("match:ready", { matchId })).toMatchObject({ ok: false, error: "NOT_A_PLAYER" });
    // Un match inexistant reste introuvable.
    expect(await intruder.emitWithAck("match:join", { matchId: "inexistant" })).toMatchObject({ ok: false, error: "NOT_FOUND" });
  });

  it("refuse la file sans pseudo et pendant un blocage anti-abus", async () => {
    const noName = await connect(await createPlayer({ username: null }));
    expect(await noName.emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" })).toMatchObject({ ok: false, error: "PROFILE_INCOMPLETE" });

    const bannedId = await createPlayer();
    await prisma.user.update({ where: { id: bannedId }, data: { queueBanUntil: new Date(Date.now() + 60_000) } });
    const banned = await connect(bannedId);
    expect(await banned.emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" })).toMatchObject({ ok: false, error: "QUEUE_COOLDOWN" });
  });

  it("n'apparie pas deux cotes trop éloignées", async () => {
    const [low, high] = await Promise.all([createPlayer({ rating: 1200 }), createPlayer({ rating: 1900 })]);
    const [a, b] = await Promise.all([connect(low), connect(high)]);
    let found = false;
    a.once("match:found", () => (found = true));
    await a.emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" });
    await b.emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(found).toBe(false);
    expect(await a.emitWithAck("queue:leave")).toEqual({ ok: true, data: { inQueue: false } });
    await b.emitWithAck("queue:leave");
  });
});

describe("en jeu : PV, manches, présence et WebRTC", () => {
  /** Match démarré avec un chrono long, pour ne pas expirer pendant le test. */
  async function startedMatch() {
    const players = await matchTwoPlayers();
    await readyBoth(players.matchId, players.p1, players.p2);
    return players;
  }

  it("chaque joueur modifie ses propres PV, l'adversaire les voit en direct", async () => {
    const { matchId, p1, p2 } = await startedMatch();
    const seen = waitForState(p2, (m) => m.live.lp[0] === 6500);
    expect(await p1.emitWithAck("live:action", { matchId, command: { type: "LP", op: { kind: "delta", amount: -1500 } } })).toEqual({ ok: true });
    const state = await seen;
    expect(state.live.lp).toEqual([6500, 8000]);
    expect(state.live.history).toMatchObject([{ slot: 0, before: 8000, after: 6500 }]);

    const halved = waitForState(p1, (m) => m.live.lp[1] === 4000);
    await p2.emitWithAck("live:action", { matchId, command: { type: "LP", op: { kind: "halve" } } });
    expect((await halved).live.lp).toEqual([6500, 4000]);

    const undone = waitForState(p2, (m) => m.live.lp[0] === 8000);
    await p1.emitWithAck("live:action", { matchId, command: { type: "LP_UNDO" } });
    await undone;
  });

  it("manches : défaite concédée, nouvelle manche à 8000, puis 2-0", async () => {
    const { matchId, p1, p2 } = await startedMatch();
    await p1.emitWithAck("live:action", { matchId, command: { type: "LP", op: { kind: "set", value: 0 } } });
    const game2 = waitForState(p1, (m) => m.live.game === 2);
    await p1.emitWithAck("live:action", { matchId, command: { type: "GAME_LOST" } });
    expect((await game2).live).toMatchObject({ games: [0, 1], lp: [8000, 8000] });

    const decided = waitForState(p1, (m) => m.live.games[1] === 2);
    await p1.emitWithAck("live:action", { matchId, command: { type: "GAME_LOST" } });
    await decided;
    expect(await p1.emitWithAck("live:action", { matchId, command: { type: "LP", op: { kind: "delta", amount: -100 } } })).toMatchObject({
      ok: false,
      error: "MATCH_DECIDED",
    });
  });

  it("refuse les commandes invalides et les PV hors duel", async () => {
    const { matchId, p1 } = await matchTwoPlayers();
    expect(await p1.emitWithAck("live:action", { matchId, command: { type: "LP", op: { kind: "set", value: 5000 } } })).toMatchObject({
      ok: false,
      error: "WRONG_STATUS",
    });
    const bogus = { type: "HACK" } as unknown as Parameters<ClientToServerEvents["live:action"]>[0]["command"];
    expect(await p1.emitWithAck("live:action", { matchId, command: bogus })).toMatchObject({ ok: false, error: "INVALID_LP" });
  });

  it("présence et relais de signalisation entre les deux joueurs uniquement", async () => {
    const ids = [await createPlayer(), await createPlayer()];
    const [a, b] = await Promise.all(ids.map(connect));
    const found = new Promise<string>((resolve) => a.once("match:found", ({ matchId }) => resolve(matchId)));
    await a.emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" });
    await b.emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" });
    const matchId = await found;

    const aSeesB = new Promise((resolve) => a.on("rtc:peer", (p) => p.userId === ids[1] && p.present && resolve(p)));
    await a.emitWithAck("match:join", { matchId });
    const bSeesA = new Promise((resolve) => b.on("rtc:peer", (p) => p.userId === ids[0] && p.present && resolve(p)));
    await b.emitWithAck("match:join", { matchId });
    await Promise.all([aSeesB, bSeesA]);

    const relayed = new Promise((resolve) => b.once("rtc:signal", resolve));
    a.emit("rtc:signal", { matchId, signal: { kind: "description", description: { type: "offer", sdp: "v=0" } } });
    expect(await relayed).toEqual({
      matchId,
      from: ids[0],
      channel: "duel",
      signal: { kind: "description", description: { type: "offer", sdp: "v=0" } },
    });

    // Un intrus qui n'a pas rejoint la salle ne peut rien relayer.
    const intruder = await connect(await createPlayer());
    let leaked = false;
    b.once("rtc:signal", () => (leaked = true));
    intruder.emit("rtc:signal", { matchId, signal: { kind: "restart" } });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(leaked).toBe(false);

    const bLeft = new Promise((resolve) => a.on("rtc:peer", (p) => p.userId === ids[1] && !p.present && resolve(p)));
    b.disconnect();
    await bLeft;
  });

  it("fournit STUN + identifiants TURN temporaires", async () => {
    const client = await connect(await createPlayer());
    const response = await client.emitWithAck("rtc:ice-servers");
    if (!response.ok) throw new Error(response.error);
    expect(response.data[0]).toEqual({ urls: ["stun:stun.example.test:3478"] });
    expect(response.data[1]).toMatchObject({ urls: ["turn:turn.example.test:3478"], username: expect.stringMatching(/^\d+:/) });
    expect(response.data[1].credential).toBeTruthy();
  });
});

describe("API interne d'administration", () => {
  const call = (path: string, body: object = {}, secret: string | null = INTERNAL_SECRET) =>
    fetch(`${url}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(secret ? { "x-internal-secret": secret } : {}) },
      body: JSON.stringify(body),
    });

  it("refuse les appels sans le bon secret", async () => {
    expect((await call("/internal/matches/x/cancel", {}, null)).status).toBe(401);
    expect((await call("/internal/matches/x/cancel", {}, "mauvais-secret")).status).toBe(401);
  });

  it("tranche un litige : victoire attribuée, cotes mises à jour, joueurs prévenus", async () => {
    const { matchId, p1, p2, p1Id, p2Id } = await matchTwoPlayers();
    await readyBoth(matchId, p1, p2);
    await p1.emitWithAck("match:declare", { matchId, claim: "WIN", score: "2-0", diceWinnerId: p1Id });
    await p2.emitWithAck("match:dispute", { matchId });

    const adminId = await createPlayer();
    const completed = waitForState(p1, (m) => m.status === "COMPLETED");
    const response = await call(`/internal/matches/${matchId}/resolve`, { resolution: "P2_WIN", adminId });
    expect(response.status).toBe(200);
    expect((await completed).outcome).toBe("P2_WIN");
    expect(await ratingOf(p2Id)).toMatchObject({ wins: 1 });

    // La décision est tracée dans le journal du match, au nom de l'admin.
    const event = await prisma.matchEvent.findFirst({ where: { matchId, type: "ADMIN_RESOLVE" } });
    expect(event).toMatchObject({ userId: adminId, payload: { resolution: "P2_WIN" } });

    // Une résolution invalide ou répétée est refusée.
    expect((await call(`/internal/matches/${matchId}/resolve`, { resolution: "N_IMPORTE_QUOI" })).status).toBe(400);
    expect((await call(`/internal/matches/${matchId}/resolve`, { resolution: "P1_WIN" })).status).toBe(409);
  });

  it("annule un match en cours, sans changement de cote", async () => {
    const { matchId, p1, p2, p1Id } = await matchTwoPlayers();
    await readyBoth(matchId, p1, p2);
    const cancelled = waitForState(p2, (m) => m.status === "CANCELLED");
    expect((await call(`/internal/matches/${matchId}/cancel`)).status).toBe(200);
    expect((await cancelled).cancelReason).toBe("ADMIN");
    expect(await ratingOf(p1Id)).toMatchObject({ matchesPlayed: 0 });
  });

  it("déconnecte un joueur suspendu et le retire de la file", async () => {
    const userId = await createPlayer();
    const client = await connect(userId);
    await client.emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" });
    const disconnected = new Promise((resolve) => client.once("disconnect", resolve));
    expect((await call(`/internal/users/${userId}/disconnect`)).status).toBe(200);
    await disconnected;
    expect(await server.queue.status(userId)).toEqual({ inQueue: false });
  });

  it("un joueur suspendu ne peut plus entrer en file (sauf suspension expirée)", async () => {
    const bannedId = await createPlayer();
    await prisma.user.update({ where: { id: bannedId }, data: { banned: true, banExpires: new Date(Date.now() + 60_000) } });
    expect(await (await connect(bannedId)).emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" })).toMatchObject({ ok: false, error: "UNAUTHORIZED" });

    const expiredId = await createPlayer();
    await prisma.user.update({ where: { id: expiredId }, data: { banned: true, banExpires: new Date(Date.now() - 1_000) } });
    const expired = await connect(expiredId);
    expect(await expired.emitWithAck("queue:join", { mode: "YGO_STANDARD:RANKED" })).toMatchObject({ ok: true });
    await expired.emitWithAck("queue:leave");
  });
});

describe("judges : appel, chat et pouvoirs", () => {
  type ChatMsg = Parameters<ServerToClientEvents["chat:message"]>[0];
  const nextChat = (client: Client, predicate: (m: ChatMsg) => boolean = () => true) =>
    new Promise<ChatMsg>((resolve) => {
      const listener = (m: ChatMsg) => {
        if (!predicate(m)) return;
        client.off("chat:message", listener);
        resolve(m);
      };
      client.on("chat:message", listener);
    });

  /** Match démarré, appel lancé par le joueur 1, pris en charge par un judge présent dans la salle. */
  async function judgedMatch() {
    const players = await matchTwoPlayers();
    await readyBoth(players.matchId, players.p1, players.p2);
    const judgeId = await createPlayer({ role: "judge" });
    const judge = await connect(judgeId);

    const subscribed = await judge.emitWithAck("judge:subscribe");
    if (!subscribed.ok) throw new Error(subscribed.error);
    const callsUpdate = new Promise<JudgeCallSummary[]>((resolve) => judge.once("judge:calls", resolve));
    const called = nextChat(players.p2, (m) => m.author === null);
    expect(await players.p1.emitWithAck("judge:call", { matchId: players.matchId })).toEqual({ ok: true });
    expect((await called).body).toMatch(/appelle un judge/);
    const call = (await callsUpdate).find((c) => c.matchId === players.matchId)!;
    expect(call).toMatchObject({ status: "OPEN", judge: null });

    // Le judge rejoint la salle en spectateur : les joueurs le voient arriver avec le rôle « judge ».
    const seen = new Promise((resolve) =>
      players.p1.on("rtc:peer", (p) => p.userId === judgeId && p.present && p.role === "judge" && resolve(p)),
    );
    expect(await judge.emitWithAck("match:join", { matchId: players.matchId })).toMatchObject({ ok: true });
    await seen;
    const taken = waitForState(players.p1, (m) => m.judgeCall?.status === "TAKEN");
    expect(await judge.emitWithAck("judge:take", { callId: call.id })).toEqual({ ok: true, data: { matchId: players.matchId } });
    expect((await taken).judgeCall?.judgeName).toBeTruthy();
    return { ...players, judge, judgeId, callId: call.id };
  }

  it("un joueur appelle, un judge prend l'appel ; un seul appel à la fois, réservé aux joueurs", async () => {
    const { matchId, p1, p2, callId } = await judgedMatch();
    expect(await p2.emitWithAck("judge:call", { matchId })).toMatchObject({ ok: false, error: "CALL_ALREADY_OPEN" });

    // Un second judge ne peut pas reprendre l'appel ni agir sur le match.
    const other = await connect(await createPlayer({ role: "judge" }));
    expect(await other.emitWithAck("judge:take", { callId })).toMatchObject({ ok: false, error: "CALL_ALREADY_OPEN" });
    expect(await other.emitWithAck("judge:extend", { matchId, minutes: 1 })).toMatchObject({ ok: false, error: "FORBIDDEN" });

    // Un simple joueur n'a accès ni au tableau des appels ni aux pouvoirs.
    expect(await p1.emitWithAck("judge:subscribe")).toMatchObject({ ok: false, error: "FORBIDDEN" });
    expect(await p1.emitWithAck("judge:decide", { matchId, outcome: "P1_WIN" })).toMatchObject({ ok: false, error: "FORBIDDEN" });
    const outsider = await connect(await createPlayer());
    expect(await outsider.emitWithAck("judge:call", { matchId })).toMatchObject({ ok: false, error: "NOT_A_PLAYER" });
  });

  it("chat partagé entre les joueurs et le judge, fermé aux autres, avec anti-flood", async () => {
    const { matchId, p1, p2, judge } = await judgedMatch();
    const text = "Il a activé deux fois la même carte";
    const toP2 = nextChat(p2, (m) => m.body === text);
    const toJudge = nextChat(judge, (m) => m.body === text);
    expect(await p1.emitWithAck("chat:send", { matchId, body: `  ${text}  ` })).toEqual({ ok: true });
    expect((await toP2).author).toMatchObject({ role: "player" });
    await toJudge;

    const reply = nextChat(p1, (m) => m.author?.role === "judge");
    await judge.emitWithAck("chat:send", { matchId, body: "Je regarde la vidéo." });
    expect((await reply).body).toBe("Je regarde la vidéo.");

    const history = await p2.emitWithAck("chat:history", { matchId });
    if (!history.ok) throw new Error(history.error);
    expect(history.data.map((m) => m.body)).toEqual(expect.arrayContaining([text, "Je regarde la vidéo."]));

    const outsider = await connect(await createPlayer());
    expect(await outsider.emitWithAck("chat:send", { matchId, body: "coucou" })).toMatchObject({ ok: false, error: "NOT_FOUND" });
    expect(await outsider.emitWithAck("chat:history", { matchId })).toMatchObject({ ok: false, error: "NOT_FOUND" });
    expect(await p1.emitWithAck("chat:send", { matchId, body: "   " })).toMatchObject({ ok: false, error: "MESSAGE_INVALID" });

    const results = [];
    for (let i = 0; i < 6; i++) results.push(await p2.emitWithAck("chat:send", { matchId, body: `msg ${i}` }));
    expect(results.filter((r) => !r.ok)).toHaveLength(1);
  });

  it("vidéo vers le judge : un signal adressé n'arrive qu'à son destinataire", async () => {
    const { matchId, p1, p2, judge, judgeId } = await judgedMatch();
    let leaked = false;
    p2.on("rtc:signal", (s) => {
      if (s.channel === "spectate") leaked = true;
    });
    const received = new Promise((resolve) => judge.once("rtc:signal", resolve));
    p1.emit("rtc:signal", { matchId, channel: "spectate", to: judgeId, signal: { kind: "restart" } });
    expect(await received).toMatchObject({ channel: "spectate", to: judgeId, signal: { kind: "restart" } });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(leaked).toBe(false);
  });

  it("pouvoirs du judge : temps additionnel, correction, perte de manche, décision", async () => {
    const { matchId, p1, p2, p2Id, judge, callId } = await judgedMatch();

    // +1 min : le chrono (1,5 s dans ce test) est repoussé, le minuteur ne coupe plus le match.
    const extended = waitForState(p1, (m) => m.extensionMs === 60_000);
    expect(await judge.emitWithAck("judge:extend", { matchId, minutes: 1 })).toEqual({ ok: true });
    await extended;
    expect(await judge.emitWithAck("judge:extend", { matchId, minutes: 2 })).toMatchObject({ ok: false, error: "INVALID_DECLARATION" });
    await new Promise((resolve) => setTimeout(resolve, PHASE_MS + 500));
    expect((await server.matches.get(matchId))!.status).toBe("IN_PROGRESS");

    // Correction directe des PV et des manches.
    const fixed = waitForState(p2, (m) => m.live.lp[0] === 3200);
    expect(await judge.emitWithAck("judge:set-live", { matchId, lp: [3200, 8000], games: [1, 0] })).toEqual({ ok: true });
    expect((await fixed).live).toMatchObject({ lp: [3200, 8000], games: [1, 0], game: 2 });

    // Perte de manche infligée au joueur 1 : la manche va au joueur 2.
    const penalty = waitForState(p2, (m) => m.live.games[1] === 1);
    expect(await judge.emitWithAck("judge:game-loss", { matchId, slot: 0 })).toEqual({ ok: true });
    await penalty;

    // Attribution du match : fin immédiate, cotes mises à jour, appel clôturé automatiquement.
    const completed = waitForState(p1, (m) => m.status === "COMPLETED");
    expect(await judge.emitWithAck("judge:decide", { matchId, outcome: "P2_WIN" })).toEqual({ ok: true });
    expect(await completed).toMatchObject({ outcome: "P2_WIN" });
    expect(await ratingOf(p2Id)).toMatchObject({ wins: 1 });
    await expect.poll(async () => (await prisma.judgeCall.findUnique({ where: { id: callId } }))?.status).toBe("CLOSED");

    // Tout est tracé dans le journal du match, au nom du judge.
    const types = (await prisma.matchEvent.findMany({ where: { matchId }, orderBy: { createdAt: "asc" } })).map((e) => e.type);
    expect(types).toEqual(
      expect.arrayContaining(["JUDGE_CALL", "JUDGE_TAKE", "JUDGE_EXTEND", "JUDGE_JUDGE_SET", "JUDGE_GAME_LOST", "JUDGE_DECISION"]),
    );
  });
});

describe("spectateurs", () => {
  const spectatorCount = (client: Client, matchId: string, count: number) =>
    new Promise<void>((resolve) => {
      const listener = (p: { matchId: string; count: number }) => {
        if (p.matchId !== matchId || p.count !== count) return;
        client.off("match:spectators", listener);
        resolve();
      };
      client.on("match:spectators", listener);
    });

  it("un membre regarde un match en cours : présence, compteur et liste des matchs en direct", async () => {
    const { matchId, p1, p2 } = await matchTwoPlayers();
    await readyBoth(matchId, p1, p2);
    const viewerId = await createPlayer();
    const viewer = await connect(viewerId);

    const seen = new Promise((resolve) => p1.on("rtc:peer", (p) => p.userId === viewerId && p.present && p.role === "spectator" && resolve(p)));
    const counted = spectatorCount(p2, matchId, 1);
    const joined = await viewer.emitWithAck("match:join", { matchId });
    expect(joined).toMatchObject({ ok: true, data: { status: "IN_PROGRESS" } });
    await Promise.all([seen, counted]);

    const list = await viewer.emitWithAck("watch:list");
    if (!list.ok) throw new Error(list.error);
    expect(list.data.find((m) => m.id === matchId)).toMatchObject({ spectators: 1, full: false, status: "IN_PROGRESS" });

    // Le spectateur ne peut pas agir sur le match.
    expect(await viewer.emitWithAck("match:ready", { matchId })).toMatchObject({ ok: false, error: "NOT_A_PLAYER" });
    expect(await viewer.emitWithAck("live:action", { matchId, command: { type: "GAME_LOST" } })).toMatchObject({ ok: false, error: "NOT_A_PLAYER" });
    expect(await viewer.emitWithAck("judge:call", { matchId })).toMatchObject({ ok: false, error: "NOT_A_PLAYER" });

    // En quittant la salle, il libère sa place.
    const left = spectatorCount(p1, matchId, 0);
    viewer.emit("match:leave", { matchId });
    await left;
  });

  it("le chat des joueurs reste invisible aux spectateurs", async () => {
    const { matchId, p1, p2 } = await matchTwoPlayers();
    await readyBoth(matchId, p1, p2);
    const viewer = await connect(await createPlayer());
    await viewer.emitWithAck("match:join", { matchId });

    let leaked = false;
    viewer.on("chat:message", () => (leaked = true));
    const delivered = new Promise((resolve) => p2.once("chat:message", resolve));
    await p1.emitWithAck("chat:send", { matchId, body: "On joue la manche 2 ?" });
    await delivered;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(leaked).toBe(false);
    expect(await viewer.emitWithAck("chat:history", { matchId })).toMatchObject({ ok: false, error: "NOT_FOUND" });
    expect(await viewer.emitWithAck("chat:send", { matchId, body: "conseil" })).toMatchObject({ ok: false, error: "NOT_FOUND" });
  });

  it("chat des spectateurs : partagé entre spectateurs, avec historique, invisible des joueurs", async () => {
    const { matchId, p1, p2 } = await matchTwoPlayers();
    await readyBoth(matchId, p1, p2);
    const [aliceId, bobId] = [await createPlayer(), await createPlayer()];
    const [alice, bob] = [await connect(aliceId), await connect(bobId)];
    await alice.emitWithAck("match:join", { matchId });
    await bob.emitWithAck("match:join", { matchId });

    let leaked = false;
    for (const player of [p1, p2]) player.on("watch:chat-message", () => (leaked = true));
    const delivered = new Promise((resolve) => bob.once("watch:chat-message", resolve));
    expect(await alice.emitWithAck("watch:chat-send", { matchId, body: "  Belle ouverture !  " })).toMatchObject({ ok: true });
    expect(await delivered).toMatchObject({ matchId, body: "Belle ouverture !", author: { id: aliceId } });

    // Un spectateur qui arrive (ou recharge la page) retrouve les messages précédents.
    const late = await connect(await createPlayer());
    await late.emitWithAck("match:join", { matchId });
    const history = await late.emitWithAck("watch:chat-history", { matchId });
    expect(history).toMatchObject({ ok: true, data: [{ body: "Belle ouverture !" }] });

    // Les joueurs n'y ont pas accès, et un message vide est refusé.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(leaked).toBe(false);
    expect(await p1.emitWithAck("watch:chat-history", { matchId })).toMatchObject({ ok: false, error: "FORBIDDEN" });
    expect(await p1.emitWithAck("watch:chat-send", { matchId, body: "coucou" })).toMatchObject({ ok: false, error: "FORBIDDEN" });
    expect(await bob.emitWithAck("watch:chat-send", { matchId, body: "   " })).toMatchObject({ ok: false, error: "MESSAGE_INVALID" });
  });

  it("refuse si un joueur n'accepte pas les spectateurs, et le match disparaît de la liste", async () => {
    const { matchId, p1Id } = await matchTwoPlayers();
    await prisma.user.update({ where: { id: p1Id }, data: { allowSpectators: false } });
    const viewer = await connect(await createPlayer());
    expect(await viewer.emitWithAck("match:join", { matchId })).toMatchObject({ ok: false, error: "SPECTATORS_DISABLED" });
    const list = await viewer.emitWithAck("watch:list");
    if (!list.ok) throw new Error(list.error);
    expect(list.data.some((m) => m.id === matchId)).toBe(false);

    const noName = await connect(await createPlayer({ username: null }));
    await prisma.user.update({ where: { id: p1Id }, data: { allowSpectators: true } });
    expect(await noName.emitWithAck("match:join", { matchId })).toMatchObject({ ok: false, error: "PROFILE_INCOMPLETE" });
  });

  it(`au plus ${MAX_SPECTATORS} spectateurs ; une place libérée peut être reprise`, async () => {
    const { matchId, p1 } = await matchTwoPlayers();
    const viewers = await Promise.all(Array.from({ length: MAX_SPECTATORS }, async () => connect(await createPlayer())));
    for (const viewer of viewers) expect(await viewer.emitWithAck("match:join", { matchId })).toMatchObject({ ok: true });

    const extra = await connect(await createPlayer());
    expect(await extra.emitWithAck("match:join", { matchId })).toMatchObject({ ok: false, error: "SPECTATORS_FULL" });
    // Un spectateur déjà présent peut rejoindre à nouveau (rechargement de page).
    expect(await viewers[0].emitWithAck("match:join", { matchId })).toMatchObject({ ok: true });

    const freed = spectatorCount(p1, matchId, MAX_SPECTATORS - 1);
    viewers[1].disconnect();
    await freed;
    expect(await extra.emitWithAck("match:join", { matchId })).toMatchObject({ ok: true });
  });
});

describe("amis : demandes, présence, messages privés et défis", () => {
  const usernameOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id }, select: { username: true } })).username!;
  const snapshot = async (client: Client) => {
    const response = await client.emitWithAck("friends:list");
    if (!response.ok) throw new Error(response.error);
    return response.data;
  };
  const changed = (client: Client) => new Promise<void>((resolve) => client.once("friends:changed", () => resolve()));

  /** Deux joueurs connectés et amis. */
  async function friendsPair() {
    const ids = [await createPlayer(), await createPlayer()];
    const [a, b] = await Promise.all(ids.map(connect));
    const notified = changed(b);
    expect(await a.emitWithAck("friends:request", { username: await usernameOf(ids[1]) })).toEqual({ ok: true, data: undefined });
    await notified;
    expect((await snapshot(b)).requests).toEqual([expect.objectContaining({ id: ids[0], direction: "incoming" })]);
    expect((await snapshot(a)).requests).toEqual([expect.objectContaining({ id: ids[1], direction: "outgoing" })]);
    expect(await b.emitWithAck("friends:respond", { userId: ids[0], accept: true })).toMatchObject({ ok: true });
    return { a, b, aId: ids[0], bId: ids[1] };
  }

  it("demande par pseudo, acceptation, présence en ligne puis hors ligne", async () => {
    const { a, b, aId, bId } = await friendsPair();
    const list = await snapshot(a);
    expect(list.requests).toEqual([]);
    expect(list.friends).toEqual([expect.objectContaining({ id: bId, presence: "ONLINE", matchId: null })]);

    expect(await a.emitWithAck("friends:request", { username: await usernameOf(bId) })).toMatchObject({ ok: false, error: "ALREADY_FRIENDS" });
    expect(await a.emitWithAck("friends:request", { username: "personne-inconnue" })).toMatchObject({ ok: false, error: "USER_NOT_FOUND" });
    expect(await a.emitWithAck("friends:request", { username: await usernameOf(aId) })).toMatchObject({ ok: false, error: "FRIEND_SELF" });

    const offline = changed(a);
    b.disconnect();
    await offline;
    expect((await snapshot(a)).friends[0]).toMatchObject({ id: bId, presence: "OFFLINE" });
  });

  it("messages privés : diffusion, non lus, réservés aux amis", async () => {
    const { a, b, aId, bId } = await friendsPair();
    const received = new Promise<string>((resolve) => b.once("dm:message", (m) => resolve(m.body)));
    const sent = await a.emitWithAck("dm:send", { userId: bId, body: "  Salut !  " });
    expect(sent).toMatchObject({ ok: true, data: { fromId: aId, toId: bId, body: "Salut !" } });
    expect(await received).toBe("Salut !");
    expect((await snapshot(b)).friends[0].unread).toBe(1);

    const history = await b.emitWithAck("dm:history", { userId: aId });
    expect(history).toMatchObject({ ok: true, data: [{ body: "Salut !" }] });
    expect((await snapshot(b)).friends[0].unread).toBe(0);

    expect(await a.emitWithAck("dm:send", { userId: bId, body: "   " })).toMatchObject({ ok: false, error: "MESSAGE_INVALID" });
    const stranger = await connect(await createPlayer());
    expect(await stranger.emitWithAck("dm:send", { userId: bId, body: "Coucou" })).toMatchObject({ ok: false, error: "NOT_FRIENDS" });

    expect(await a.emitWithAck("friends:remove", { userId: bId })).toMatchObject({ ok: true });
    expect(await b.emitWithAck("dm:send", { userId: aId, body: "Encore là ?" })).toMatchObject({ ok: false, error: "NOT_FRIENDS" });
  });

  it("défi accepté → match non classé ; l'ami apparaît en match et peut être regardé", async () => {
    const { a, b, aId, bId } = await friendsPair();
    const challenged = new Promise((resolve) => b.once("challenge:received", resolve));
    expect(await a.emitWithAck("challenge:send", { userId: bId })).toMatchObject({ ok: true, data: { fromId: aId, toId: bId } });
    expect(await challenged).toMatchObject({ fromId: aId });

    const closed = new Promise<{ reason: string; matchId?: string }>((resolve) => a.once("challenge:closed", resolve));
    const accepted = await b.emitWithAck("challenge:respond", { userId: aId, accept: true });
    if (!accepted.ok || !accepted.data.matchId) throw new Error("défi non accepté");
    const matchId = accepted.data.matchId;
    expect(await closed).toEqual({ fromId: aId, toId: bId, reason: "ACCEPTED", matchId });
    // Un défi ne s'accepte qu'une fois.
    expect(await b.emitWithAck("challenge:respond", { userId: aId, accept: true })).toMatchObject({ ok: false, error: "CHALLENGE_EXPIRED" });

    const joined = await a.emitWithAck("match:join", { matchId });
    expect(joined.ok && joined.data.ranked).toBe(false);
    expect(joined.ok && joined.data.players[0].id).toBe(aId);

    // Un ami commun voit les deux en match, et peut regarder.
    const watcherId = await createPlayer();
    await prisma.friendship.create({ data: { requesterId: watcherId, addresseeId: aId, status: "ACCEPTED" } });
    const watcher = await connect(watcherId);
    expect((await snapshot(watcher)).friends[0]).toMatchObject({ id: aId, presence: "IN_MATCH", matchId, spectate: "OK" });
    expect(await b.emitWithAck("challenge:send", { userId: aId })).toMatchObject({ ok: false, error: "IN_MATCH" });
  });

  it("défi refusé, et défi impossible vers un ami hors ligne", async () => {
    const { a, b, aId, bId } = await friendsPair();
    await a.emitWithAck("challenge:send", { userId: bId });
    const closed = new Promise<{ reason: string }>((resolve) => a.once("challenge:closed", resolve));
    expect(await b.emitWithAck("challenge:respond", { userId: aId, accept: false })).toEqual({ ok: true, data: { matchId: null } });
    expect((await closed).reason).toBe("DECLINED");

    const offline = changed(a);
    b.disconnect();
    await offline;
    expect(await a.emitWithAck("challenge:send", { userId: bId })).toMatchObject({ ok: false, error: "FRIEND_OFFLINE" });
  });
});

describe("Commander (Magic) : parties à 2, 3 ou 4 joueurs", () => {
  /** N joueurs entrent dans la file Commander à N et rejoignent la partie créée (clients rangés par siège). */
  async function commanderPod(size: 2 | 3 | 4) {
    const ids: string[] = [];
    for (let i = 0; i < size; i++) ids.push(await createPlayer());
    const clientsById = new Map<string, Client>();
    for (const id of ids) clientsById.set(id, await connect(id));
    const found = Promise.all(
      ids.map((id) => new Promise<string>((resolve) => clientsById.get(id)!.once("match:found", ({ matchId }) => resolve(matchId)))),
    );
    const mode = `MTG_COMMANDER:${size}` as QueueMode;
    for (const [i, id] of ids.entries()) {
      const joined = await clientsById.get(id)!.emitWithAck("queue:join", { mode });
      // Le compteur de la file augmente avec chaque joueur (le dernier complète le groupe).
      if (i < size - 1) expect(joined).toMatchObject({ ok: true, data: { inQueue: true, mode, waiting: i + 1 } });
    }
    const matchIds = await found;
    expect(new Set(matchIds).size).toBe(1);
    const matchId = matchIds[0];
    let match: CommanderMatch | null = null;
    for (const id of ids) {
      const joined = await clientsById.get(id)!.emitWithAck("match:join", { matchId });
      if (!joined.ok || joined.data.format !== "MTG_COMMANDER") throw new Error("partie Commander attendue");
      match = joined.data;
    }
    const seats = match!.players.map((p) => clientsById.get(p.id)!);
    return { matchId, match: match!, seats, ids: match!.players.map((p) => p.id) };
  }

  async function startPod(matchId: string, seats: Client[]) {
    const started = waitForState<CommanderMatch>(seats[0], (m) => m.status === "IN_PROGRESS");
    for (const client of seats) expect(await client.emitWithAck("match:ready", { matchId })).toEqual({ ok: true });
    return started;
  }

  it("partie à 3 : 40 PV, pas de chrono, compteurs, élimination, déclaration confirmée par tous", async () => {
    const { matchId, match, seats, ids } = await commanderPod(3);
    expect(match).toMatchObject({ format: "MTG_COMMANDER", playerCount: 3, ranked: false, status: "READY_CHECK" });
    expect(match.live.seats.map((s) => s.life)).toEqual([40, 40, 40]);

    // Tant que tout le monde n'est pas prêt, la partie attend.
    const started = waitForState<CommanderMatch>(seats[0], (m) => m.status === "IN_PROGRESS");
    expect(await seats[0].emitWithAck("match:ready", { matchId })).toEqual({ ok: true });
    expect(await seats[1].emitWithAck("match:ready", { matchId })).toEqual({ ok: true });
    expect((await prisma.match.findUniqueOrThrow({ where: { id: matchId } })).status).toBe("READY_CHECK");
    expect(await seats[2].emitWithAck("match:ready", { matchId })).toEqual({ ok: true });
    expect((await started).startedAt).not.toBeNull();
    expect("endsAt" in (await started)).toBe(false);

    // Chaque joueur ne modifie que ses propres compteurs.
    const hit = waitForState<CommanderMatch>(seats[1], (m) => m.live.seats[0].life === 28);
    expect(await seats[0].emitWithAck("commander:action", { matchId, command: { type: "COMMANDER", from: 1, amount: 12 } })).toEqual({ ok: true });
    expect((await hit).live.seats[0].commanderDamage).toEqual([0, 12, 0]);
    const out = waitForState<CommanderMatch>(seats[0], (m) => m.live.eliminated.includes(1));
    expect(await seats[1].emitWithAck("commander:action", { matchId, command: { type: "POISON", amount: 10 } })).toEqual({ ok: true });
    expect((await out).live.eliminated).toEqual([1]);
    // Commandes invalides : montant nul, commandant de soi-même ; actions propres au Yu-Gi-Oh! refusées.
    expect(await seats[2].emitWithAck("commander:action", { matchId, command: { type: "LIFE", amount: 0 } })).toMatchObject({
      ok: false,
      error: "INVALID_LP",
    });
    expect(await seats[2].emitWithAck("commander:action", { matchId, command: { type: "COMMANDER", from: 2, amount: 3 } })).toMatchObject({ ok: false });
    expect(await seats[0].emitWithAck("live:action", { matchId, command: { type: "GAME_LOST" } })).toMatchObject({ ok: false, error: "WRONG_STATUS" });

    // Déclaration : le siège 2 annonce sa victoire ; il faut la confirmation des deux autres.
    expect(await seats[2].emitWithAck("commander:declare", { matchId, winnerId: ids[2] })).toEqual({ ok: true });
    expect(await seats[2].emitWithAck("match:confirm", { matchId })).toMatchObject({ ok: false, error: "OWN_DECLARATION" });
    expect(await seats[0].emitWithAck("match:confirm", { matchId })).toEqual({ ok: true });
    const pending = await prisma.match.findUniqueOrThrow({ where: { id: matchId }, select: { status: true, confirmedBy: true } });
    expect(pending.status).toBe("AWAITING_CONFIRMATION");
    expect([...pending.confirmedBy].sort()).toEqual([ids[0], ids[2]].sort());
    const done = waitForState<CommanderMatch>(seats[0], (m) => m.status === "COMPLETED");
    expect(await seats[1].emitWithAck("match:confirm", { matchId })).toEqual({ ok: true });
    expect(await done).toMatchObject({ winnerId: ids[2] });

    // Jamais classé : cotes inchangées.
    for (const id of ids) expect(await ratingOf(id)).toMatchObject({ rating: 1500, matchesPlayed: 0 });
  });

  it("partie à 4 : 40 PV ; abandons successifs → victoire automatique du dernier en jeu", async () => {
    const { matchId, match, seats, ids } = await commanderPod(4);
    expect(match.live.seats.map((s) => s.life)).toEqual([40, 40, 40, 40]);
    await startPod(matchId, seats);
    for (const seat of [0, 1]) {
      expect(await seats[seat].emitWithAck("commander:action", { matchId, command: { type: "CONCEDE" } })).toEqual({ ok: true });
    }
    const done = waitForState<CommanderMatch>(seats[3], (m) => m.status === "COMPLETED");
    expect(await seats[2].emitWithAck("commander:action", { matchId, command: { type: "CONCEDE" } })).toEqual({ ok: true });
    const final = await done;
    expect(final).toMatchObject({ winnerId: ids[3], conceded: true });
    expect(final.live.eliminated).toEqual([0, 1, 2]);
  });

  it("partie à 2 : 20 PV ; contestation → litige tranché par l'admin (partie nulle)", async () => {
    const { matchId, match, seats, ids } = await commanderPod(2);
    expect(match.live.seats.map((s) => s.life)).toEqual([20, 20]);
    await startPod(matchId, seats);
    expect(await seats[0].emitWithAck("commander:declare", { matchId, winnerId: ids[0] })).toEqual({ ok: true });
    const disputed = waitForState<CommanderMatch>(seats[0], (m) => m.status === "DISPUTED");
    expect(await seats[1].emitWithAck("match:dispute", { matchId })).toEqual({ ok: true });
    await disputed;

    const resolved = waitForState<CommanderMatch>(seats[0], (m) => m.status === "COMPLETED");
    const response = await fetch(`${url}/internal/matches/${matchId}/resolve-commander`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-secret": INTERNAL_SECRET },
      body: JSON.stringify({ winnerId: null }),
    });
    expect(response.status).toBe(200);
    expect(await resolved).toMatchObject({ winnerId: null });
  });

  it("ready check manqué : partie annulée", async () => {
    const { matchId, seats } = await commanderPod(3);
    const cancelled = waitForState<CommanderMatch>(seats[0], (m) => m.status === "CANCELLED", PHASE_MS + 4_000);
    await seats[0].emitWithAck("match:ready", { matchId });
    expect(await cancelled).toMatchObject({ cancelReason: "READY_TIMEOUT" });
  });

  it("judges : appel vu seulement par les judges de Magic ; correction des compteurs et décision", async () => {
    const { matchId, seats, ids } = await commanderPod(3);
    await startPod(matchId, seats);
    const mtgJudgeId = await createPlayer({ role: "judge" });
    const ygoJudgeId = await createPlayer({ role: "judge" });
    await prisma.user.update({ where: { id: mtgJudgeId }, data: { judgeGames: ["MAGIC"] } });
    await prisma.user.update({ where: { id: ygoJudgeId }, data: { judgeGames: ["YUGIOH"] } });
    const [mtgJudge, ygoJudge] = [await connect(mtgJudgeId), await connect(ygoJudgeId)];
    await mtgJudge.emitWithAck("judge:subscribe");
    await ygoJudge.emitWithAck("judge:subscribe");

    let ygoSawCall = false;
    ygoJudge.on("judge:calls", (calls) => {
      if (calls.some((c) => c.matchId === matchId)) ygoSawCall = true;
    });
    const received = new Promise<JudgeCallSummary[]>((resolve) =>
      mtgJudge.on("judge:calls", (calls) => {
        if (calls.some((c) => c.matchId === matchId)) resolve(calls);
      }),
    );
    expect(await seats[1].emitWithAck("judge:call", { matchId })).toEqual({ ok: true, data: undefined });
    const call = (await received).find((c) => c.matchId === matchId)!;
    expect(call).toMatchObject({ game: "MAGIC", format: "MTG_COMMANDER" });
    expect(call.players).toHaveLength(3);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(ygoSawCall).toBe(false);

    expect(await mtgJudge.emitWithAck("judge:take", { callId: call.id })).toMatchObject({ ok: true });
    await mtgJudge.emitWithAck("match:join", { matchId });
    const corrected = waitForState<CommanderMatch>(seats[0], (m) => m.live.seats[2].life === 7);
    expect(
      await mtgJudge.emitWithAck("judge:commander-set", { matchId, seat: 2, life: 7, poison: 2, commanderDamage: [3, 0, 0] }),
    ).toEqual({ ok: true, data: undefined });
    expect((await corrected).live.seats[2]).toMatchObject({ life: 7, poison: 2, commanderDamage: [3, 0, 0] });
    const decided = waitForState<CommanderMatch>(seats[0], (m) => m.status === "COMPLETED");
    expect(await mtgJudge.emitWithAck("judge:commander-decide", { matchId, winnerId: ids[1] })).toEqual({ ok: true, data: undefined });
    expect(await decided).toMatchObject({ winnerId: ids[1] });
  });

  it("modérateur : arbitre comme un judge ; jeux changés par la modération appliqués à ses onglets ouverts", async () => {
    const { matchId, seats } = await commanderPod(3);
    await startPod(matchId, seats);
    const moderatorId = await createPlayer({ role: "moderator" });
    await prisma.user.update({ where: { id: moderatorId }, data: { judgeGames: ["YUGIOH"] } });
    const moderator = await connect(moderatorId);
    expect(await moderator.emitWithAck("judge:subscribe")).toMatchObject({ ok: true });
    // Yu-Gi-Oh! seulement : l'appel de la partie de Commander ne lui parvient pas.
    let sawCall = false;
    moderator.on("judge:calls", (calls) => {
      if (calls.some((c) => c.matchId === matchId)) sawCall = true;
    });
    expect(await seats[1].emitWithAck("judge:call", { matchId })).toEqual({ ok: true, data: undefined });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sawCall).toBe(false);

    // Magic attribué par la modération : la liste filtrée arrive aussitôt, sans nouvel abonnement.
    const received = new Promise<JudgeCallSummary[]>((resolve) =>
      moderator.on("judge:calls", (calls) => {
        if (calls.some((c) => c.matchId === matchId)) resolve(calls);
      }),
    );
    await prisma.user.update({ where: { id: moderatorId }, data: { judgeGames: ["MAGIC"] } });
    const response = await fetch(`${url}/internal/users/${moderatorId}/judge-games`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-secret": INTERNAL_SECRET },
      body: "{}",
    });
    expect(response.status).toBe(200);
    const call = (await received).find((c) => c.matchId === matchId)!;
    expect(await moderator.emitWithAck("judge:take", { callId: call.id })).toMatchObject({ ok: true });
  });

  it("défi Commander entre amis : partie à 2 joueurs (20 PV)", async () => {
    const [aId, bId] = [await createPlayer(), await createPlayer()];
    await prisma.friendship.create({ data: { requesterId: aId, addresseeId: bId, status: "ACCEPTED" } });
    const [a, b] = [await connect(aId), await connect(bId)];
    expect(await a.emitWithAck("challenge:send", { userId: bId, format: "MTG_COMMANDER" })).toMatchObject({
      ok: true,
      data: { format: "MTG_COMMANDER" },
    });
    const accepted = await b.emitWithAck("challenge:respond", { userId: aId, accept: true });
    if (!accepted.ok || !accepted.data.matchId) throw new Error("défi non accepté");
    const joined = await a.emitWithAck("match:join", { matchId: accepted.data.matchId });
    expect(joined.ok && joined.data).toMatchObject({ format: "MTG_COMMANDER", game: "MAGIC", playerCount: 2, live: { seats: [{ life: 20 }, { life: 20 }] } });
  });
});

describe("formats : files, PV de départ et cote propres à chaque format", () => {
  it("Genesys classé : seule la cote Genesys change, pas celle de Yu-Gi-Oh! Standard", async () => {
    const { matchId, p1, p2, p1Id, p2Id, match } = await matchTwoPlayers([1600, 1600], "YGO_GENESYS:RANKED");
    expect(match).toMatchObject({ game: "YUGIOH", format: "YGO_GENESYS", ranked: true, live: { lp: [8000, 8000] } });
    await readyBoth(matchId, p1, p2);
    const completed = waitForState(p1, (m) => m.status === "COMPLETED");
    expect(await p2.emitWithAck("match:concede", { matchId })).toEqual({ ok: true });
    await completed;

    // Cote Standard intacte (1600, fixée à la création), cote Genesys créée à 1500 puis mise à jour.
    expect(await ratingOf(p1Id)).toMatchObject({ rating: 1600, matchesPlayed: 0 });
    const [winner, loser] = await Promise.all([ratingOf(p1Id, "YGO_GENESYS"), ratingOf(p2Id, "YGO_GENESYS")]);
    expect(winner).toMatchObject({ wins: 1, matchesPlayed: 1 });
    expect(loser).toMatchObject({ losses: 1, matchesPlayed: 1 });
    expect(winner.rating).toBeGreaterThan(1500);
  });

  it("Magic Standard : duel Bo3 à 20 PV, nouvelle manche à 20 PV", async () => {
    const { matchId, p1, p2, match } = await matchTwoPlayers([1500, 1500], "MTG_STANDARD:UNRANKED");
    expect(match).toMatchObject({ game: "MAGIC", format: "MTG_STANDARD", ranked: false, live: { lp: [20, 20], startingLp: 20 } });
    await readyBoth(matchId, p1, p2);
    expect(await p1.emitWithAck("live:action", { matchId, command: { type: "LP", op: { kind: "delta", amount: -7 } } })).toEqual({ ok: true });
    const nextGame = waitForState(p2, (m) => m.live.game === 2);
    expect(await p1.emitWithAck("live:action", { matchId, command: { type: "GAME_LOST" } })).toEqual({ ok: true });
    expect((await nextGame).live.lp).toEqual([20, 20]);
  });

  it("les files de formats différents ne s'apparient pas entre elles", async () => {
    const [a, b] = await Promise.all([createPlayer(), createPlayer()]);
    const [ca, cb] = await Promise.all([connect(a), connect(b)]);
    let matched = false;
    for (const c of [ca, cb]) c.once("match:found", () => (matched = true));
    await ca.emitWithAck("queue:join", { mode: "YGO_EDISON:RANKED" });
    await cb.emitWithAck("queue:join", { mode: "MTG_PAUPER:RANKED" });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(matched).toBe(false);
    for (const c of [ca, cb]) await c.emitWithAck("queue:leave");
  });
});
