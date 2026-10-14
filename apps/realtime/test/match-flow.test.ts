// Test d'intégration : vrais clients Socket.IO contre le serveur, avec PostgreSQL et Redis (docker compose).
// Les durées sont raccourcies pour que les minuteurs se déclenchent en quelques secondes.

import { randomUUID } from "node:crypto";
import { prisma } from "@ygo/db";
import type { ClientToServerEvents, PublicMatch, ServerToClientEvents } from "@ygo/shared";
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

async function createPlayer(overrides: { rating?: number; username?: string | null } = {}) {
  const id = randomUUID();
  const tag = `${RUN_ID}-${id.slice(0, 8)}`;
  await prisma.user.create({
    data: {
      id,
      name: tag,
      email: `${tag}@example.test`,
      emailVerified: true,
      username: overrides.username === undefined ? `t${tag}` : overrides.username,
      rating: overrides.rating ?? 1500,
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

function waitForState(client: Client, predicate: (m: PublicMatch) => boolean, timeoutMs = 6_000) {
  return new Promise<PublicMatch>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("état attendu non reçu")), timeoutMs);
    const listener = (match: PublicMatch) => {
      if (!predicate(match)) return;
      clearTimeout(timer);
      client.off("match:state", listener);
      resolve(match);
    };
    client.on("match:state", listener);
  });
}

/** Deux joueurs entrent en file, sont appariés et rejoignent la salle du match. */
async function matchTwoPlayers(ratings: [number, number] = [1500, 1500]) {
  const ids = [await createPlayer({ rating: ratings[0] }), await createPlayer({ rating: ratings[1] })];
  const [a, b] = await Promise.all(ids.map(connect));
  const found = Promise.all(
    [a, b].map((c) => new Promise<string>((resolve) => c.once("match:found", ({ matchId }) => resolve(matchId)))),
  );
  expect(await a.emitWithAck("queue:join")).toMatchObject({ ok: true, data: { inQueue: true } });
  expect(await b.emitWithAck("queue:join")).toMatchObject({ ok: true, data: { inQueue: true } });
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

const ratingOf = async (id: string) =>
  (await prisma.user.findUniqueOrThrow({ where: { id }, select: { rating: true, wins: true, losses: true, matchesPlayed: true } }));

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
    expect(await p1.emitWithAck("queue:join")).toMatchObject({ ok: false, error: "IN_MATCH" });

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

  it("un non-joueur ne peut ni rejoindre ni agir sur le match", async () => {
    const { matchId } = await matchTwoPlayers();
    const intruder = await connect(await createPlayer());
    expect(await intruder.emitWithAck("match:join", { matchId })).toMatchObject({ ok: false, error: "NOT_FOUND" });
    expect(await intruder.emitWithAck("match:ready", { matchId })).toMatchObject({ ok: false, error: "NOT_A_PLAYER" });
  });

  it("refuse la file sans pseudo et pendant un blocage anti-abus", async () => {
    const noName = await connect(await createPlayer({ username: null }));
    expect(await noName.emitWithAck("queue:join")).toMatchObject({ ok: false, error: "PROFILE_INCOMPLETE" });

    const bannedId = await createPlayer();
    await prisma.user.update({ where: { id: bannedId }, data: { queueBanUntil: new Date(Date.now() + 60_000) } });
    const banned = await connect(bannedId);
    expect(await banned.emitWithAck("queue:join")).toMatchObject({ ok: false, error: "QUEUE_COOLDOWN" });
  });

  it("n'apparie pas deux cotes trop éloignées", async () => {
    const [low, high] = await Promise.all([createPlayer({ rating: 1200 }), createPlayer({ rating: 1900 })]);
    const [a, b] = await Promise.all([connect(low), connect(high)]);
    let found = false;
    a.once("match:found", () => (found = true));
    await a.emitWithAck("queue:join");
    await b.emitWithAck("queue:join");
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
    await a.emitWithAck("queue:join");
    await b.emitWithAck("queue:join");
    const matchId = await found;

    const aSeesB = new Promise((resolve) => a.on("rtc:peer", (p) => p.userId === ids[1] && p.present && resolve(p)));
    await a.emitWithAck("match:join", { matchId });
    const bSeesA = new Promise((resolve) => b.on("rtc:peer", (p) => p.userId === ids[0] && p.present && resolve(p)));
    await b.emitWithAck("match:join", { matchId });
    await Promise.all([aSeesB, bSeesA]);

    const relayed = new Promise((resolve) => b.once("rtc:signal", resolve));
    a.emit("rtc:signal", { matchId, signal: { kind: "description", description: { type: "offer", sdp: "v=0" } } });
    expect(await relayed).toEqual({ matchId, from: ids[0], signal: { kind: "description", description: { type: "offer", sdp: "v=0" } } });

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
    await client.emitWithAck("queue:join");
    const disconnected = new Promise((resolve) => client.once("disconnect", resolve));
    expect((await call(`/internal/users/${userId}/disconnect`)).status).toBe(200);
    await disconnected;
    expect(await server.queue.status(userId)).toEqual({ inQueue: false });
  });

  it("un joueur suspendu ne peut plus entrer en file (sauf suspension expirée)", async () => {
    const bannedId = await createPlayer();
    await prisma.user.update({ where: { id: bannedId }, data: { banned: true, banExpires: new Date(Date.now() + 60_000) } });
    expect(await (await connect(bannedId)).emitWithAck("queue:join")).toMatchObject({ ok: false, error: "UNAUTHORIZED" });

    const expiredId = await createPlayer();
    await prisma.user.update({ where: { id: expiredId }, data: { banned: true, banExpires: new Date(Date.now() - 1_000) } });
    const expired = await connect(expiredId);
    expect(await expired.emitWithAck("queue:join")).toMatchObject({ ok: true });
    await expired.emitWithAck("queue:leave");
  });
});
