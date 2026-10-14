import type {
  ActionError,
  Ack,
  ClientToServerEvents,
  LiveCommand,
  LpOperation,
  MatchAction,
  ServerToClientEvents,
} from "@ygo/shared";
import Fastify from "fastify";
import { Redis } from "ioredis";
import { timingSafeEqual } from "node:crypto";
import { Server, type Socket } from "socket.io";
import type { Authenticator, AuthUser } from "./auth.ts";
import type { RealtimeConfig } from "./config.ts";
import { MatchService } from "./matches/service.ts";
import { MatchTimers } from "./matches/timers.ts";
import { MatchmakingQueue } from "./matchmaking/queue.ts";
import { iceServersFor } from "./turn.ts";

type SocketData = { user: AuthUser };
type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type AppServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const userRoom = (userId: string) => `user:${userId}`;
const matchRoom = (matchId: string) => `match:${matchId}`;

export async function createRealtimeServer(config: RealtimeConfig, authenticate: Authenticator) {
  const fastify = Fastify({ logger: false });
  fastify.get("/health", async () => ({ ok: true }));

  const io: AppServer = new Server(fastify.server, {
    cors: { origin: config.webUrl, credentials: true },
  });

  const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
  const timerConnection = new Redis(config.redisUrl, { maxRetriesPerRequest: null });

  // Le service est créé avant les minuteurs : le worker peut traiter des jobs dès sa construction.
  const matches: MatchService = new MatchService({
    timings: config.timings,
    scheduleTimer: (matchId, kind, at) => timers.schedule(matchId, kind, at),
    broadcast: (match) => io.to(matchRoom(match.id)).emit("match:state", match),
    notifyActiveMatch: (userId, matchId) =>
      io.to(userRoom(userId)).emit("session:active-match", matchId ? { matchId } : null),
  });
  const timers = new MatchTimers(timerConnection, config.redisPrefix, async ({ matchId, kind }) => {
    const result = await matches.apply(matchId, { type: kind });
    if (!result.ok && result.error === "TOO_EARLY") return { retryInMs: 250 };
  });
  const queue = new MatchmakingQueue(redis, config.redisPrefix);

  // ─── Authentification de la connexion WebSocket ───────────────────────
  io.use(async (socket, next) => {
    try {
      const user = await authenticate(socket.handshake.headers.cookie ?? "");
      if (!user) return next(new Error("UNAUTHORIZED"));
      socket.data.user = user;
      next();
    } catch (error) {
      next(error as Error);
    }
  });

  io.on("connection", (socket: AppSocket) => {
    const { id: userId } = socket.data.user;
    // Les gestionnaires sont enregistrés de façon synchrone, avant tout `await`,
    // sinon les premiers événements envoyés par le client seraient perdus.
    void socket.join(userRoom(userId));
    void (async () => {
      const activeMatchId = await matches.findActiveMatchId(userId);
      socket.emit("session:active-match", activeMatchId ? { matchId: activeMatchId } : null);
      socket.emit("queue:status", await queue.status(userId));
    })().catch((error) => console.error(error));

    socket.on("session:get", (ack) =>
      handle(ack, async () => ({
        ok: true,
        data: { queue: await queue.status(userId), activeMatchId: await matches.findActiveMatchId(userId) },
      })),
    );

    socket.on("queue:join", (ack) =>
      handle(ack, async () => {
        const result = await queue.join(userId, await matches.findActiveMatchId(userId));
        if (!result.ok) return result;
        io.to(userRoom(userId)).emit("queue:status", result.status);
        return { ok: true, data: result.status };
      }),
    );

    socket.on("queue:leave", (ack) =>
      handle(ack, async () => {
        const status = await queue.leave(userId);
        io.to(userRoom(userId)).emit("queue:status", status);
        return { ok: true, data: status };
      }),
    );

    socket.on("match:join", (payload, ack) =>
      handle(ack, async () => {
        const matchId = String(payload?.matchId ?? "");
        if (!(await matches.isPlayer(matchId, userId))) return { ok: false, error: "NOT_FOUND" };
        const room = matchRoom(matchId);
        await socket.join(room);
        // Présence : on prévient l'adversaire, et on indique au nouvel arrivant qui est déjà là.
        socket.to(room).emit("rtc:peer", { matchId, userId, present: true });
        const others = new Set((await io.in(room).fetchSockets()).map((s) => s.data.user.id).filter((id) => id !== userId));
        for (const other of others) socket.emit("rtc:peer", { matchId, userId: other, present: true });
        return { ok: true, data: (await matches.get(matchId))! };
      }),
    );

    socket.on("live:action", (payload, ack) =>
      handle(ack, async () => {
        const command = parseLiveCommand(payload?.command);
        if (!command) return { ok: false, error: "INVALID_LP" };
        const result = await matches.applyLive(String(payload?.matchId ?? ""), userId, command);
        return result.ok ? { ok: true, data: undefined } : result;
      }),
    );

    socket.on("rtc:ice-servers", (ack) => handle(ack, async () => ({ ok: true, data: iceServersFor(userId, config.turn) })));

    // Relais de signalisation WebRTC : uniquement vers la salle d'un match que ce socket a rejoint.
    socket.on("rtc:signal", (payload) => {
      const matchId = String(payload?.matchId ?? "");
      if (!socket.rooms.has(matchRoom(matchId)) || !payload?.signal) return;
      socket.to(matchRoom(matchId)).emit("rtc:signal", { matchId, from: userId, signal: payload.signal });
    });

    const playerAction = (build: (payload: { matchId: string }) => MatchAction) => (payload: { matchId: string }, ack: Ack) =>
      handle(ack, async () => {
        const result = await matches.apply(String(payload?.matchId ?? ""), build(payload));
        return result.ok ? { ok: true, data: undefined } : result;
      });

    socket.on("match:ready", playerAction(() => ({ type: "READY", userId })));
    socket.on("match:finish", playerAction(() => ({ type: "FINISH", userId })));
    socket.on("match:confirm", playerAction(() => ({ type: "CONFIRM", userId })));
    socket.on("match:dispute", playerAction(() => ({ type: "DISPUTE", userId })));
    socket.on("match:concede", playerAction(() => ({ type: "CONCEDE", userId })));
    socket.on(
      "match:declare",
      playerAction((payload) => {
        const p = payload as Parameters<ClientToServerEvents["match:declare"]>[0];
        return p.claim === "WIN"
          ? { type: "DECLARE", userId, claim: "WIN", score: p.score, diceWinnerId: String(p.diceWinnerId) }
          : { type: "DECLARE", userId, claim: "NO_WINNER", diceWinnerId: String(p.diceWinnerId) };
      }),
    );

    // Mémorise les salles de match avant que Socket.IO ne les vide.
    let matchRooms: string[] = [];
    socket.on("disconnecting", () => {
      matchRooms = [...socket.rooms].filter((room) => room.startsWith("match:"));
    });

    socket.on("disconnect", async () => {
      // Un joueur qui ferme son dernier onglet quitte la file d'attente.
      const remaining = await io.in(userRoom(userId)).fetchSockets();
      if (remaining.length === 0) await queue.leave(userId);

      for (const room of matchRooms) {
        const stillThere = (await io.in(room).fetchSockets()).some((s) => s.data.user.id === userId);
        if (!stillThere) io.to(room).emit("rtc:peer", { matchId: room.slice("match:".length), userId, present: false });
      }
    });
  });

  // ─── API interne (appelée par le site, jamais par les navigateurs) ──────
  fastify.register(async (internal) => {
    internal.addHook("onRequest", async (request, reply) => {
      const given = Buffer.from(String(request.headers["x-internal-secret"] ?? ""));
      const expected = Buffer.from(config.internalSecret ?? "");
      if (!config.internalSecret) return reply.code(503).send({ ok: false, error: "INTERNAL_API_DISABLED" });
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return reply.code(401).send({ ok: false, error: "UNAUTHORIZED" });
      }
    });

    type MatchParams = { Params: { id: string }; Body: { resolution?: string; adminId?: string } };
    const RESOLUTIONS = ["P1_WIN", "P2_WIN", "DOUBLE_LOSS", "CANCEL"] as const;

    // Décision sur un litige : victoire d'un joueur, défaite des deux, ou annulation.
    internal.post<MatchParams>("/internal/matches/:id/resolve", async (request, reply) => {
      const resolution = RESOLUTIONS.find((r) => r === request.body?.resolution);
      if (!resolution) return reply.code(400).send({ ok: false, error: "INVALID_RESOLUTION" });
      const result = await matches.apply(request.params.id, { type: "ADMIN_RESOLVE", resolution }, request.body?.adminId);
      return reply.code(result.ok ? 200 : 409).send(result.ok ? { ok: true } : result);
    });

    // Annulation d'un match non terminé, quelle que soit sa phase.
    internal.post<MatchParams>("/internal/matches/:id/cancel", async (request, reply) => {
      const result = await matches.apply(request.params.id, { type: "ADMIN_CANCEL" }, request.body?.adminId);
      return reply.code(result.ok ? 200 : 409).send(result.ok ? { ok: true } : result);
    });

    // Joueur suspendu : retiré de la file et déconnecté du temps réel.
    internal.post<{ Params: { id: string } }>("/internal/users/:id/disconnect", async (request) => {
      await queue.leave(request.params.id);
      io.in(userRoom(request.params.id)).disconnectSockets(true);
      return { ok: true };
    });
  });

  // ─── Boucle de matchmaking ──────────────────────────────────────────
  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      for (const [a, b] of await queue.takePairs(config.matchmakingTickMs * 5)) {
        try {
          const match = await matches.create(a, b);
          await queue.rememberOpponents(a, b);
          for (const userId of [a, b]) {
            io.to(userRoom(userId)).emit("queue:status", { inQueue: false });
            io.to(userRoom(userId)).emit("match:found", { matchId: match.id });
            io.to(userRoom(userId)).emit("session:active-match", { matchId: match.id });
          }
        } catch (error) {
          console.error("Création de match impossible", error);
          await Promise.all([queue.requeue(a, Date.now()), queue.requeue(b, Date.now())]);
        }
      }
    } catch (error) {
      console.error("Tick de matchmaking en échec", error);
    } finally {
      ticking = false;
    }
  };
  const interval = setInterval(tick, config.matchmakingTickMs);

  // Rattrape les échéances manquées pendant un arrêt (si Redis a perdu les minuteurs).
  for (const { matchId, kind } of await matches.findOverdue()) {
    await timers.schedule(matchId, kind, new Date());
  }

  return {
    io,
    queue,
    matches,
    timers,
    async listen() {
      await fastify.listen({ port: config.port, host: "0.0.0.0" });
      const address = fastify.server.address();
      return typeof address === "object" && address ? address.port : config.port;
    },
    async close() {
      clearInterval(interval);
      io.close();
      await fastify.close();
      await timers.close();
      redis.disconnect();
      timerConnection.disconnect();
    },
  };
}

/** Valide une commande reçue du client (forme et types), sans faire confiance au payload. */
function parseLiveCommand(raw: unknown): LiveCommand | null {
  if (!raw || typeof raw !== "object") return null;
  const command = raw as { type?: unknown; op?: { kind?: unknown; amount?: unknown; value?: unknown } };
  switch (command.type) {
    case "LP_UNDO":
    case "GAME_LOST":
    case "GAME_UNDO":
      return { type: command.type };
    case "LP": {
      const op = command.op;
      let parsed: LpOperation | null = null;
      if (op?.kind === "delta" && typeof op.amount === "number") parsed = { kind: "delta", amount: op.amount };
      if (op?.kind === "set" && typeof op.value === "number") parsed = { kind: "set", value: op.value };
      if (op?.kind === "halve") parsed = { kind: "halve" };
      return parsed ? { type: "LP", op: parsed } : null;
    }
    default:
      return null;
  }
}

type HandlerResult<T> = { ok: true; data: T } | { ok: false; error: ActionError; until?: string };

/** Exécute un gestionnaire d'événement et renvoie toujours une réponse (même en cas d'exception). */
async function handle<T>(ack: Ack<T> | undefined, fn: () => Promise<HandlerResult<T>>) {
  const reply = typeof ack === "function" ? ack : () => {};
  try {
    reply(await fn());
  } catch (error) {
    console.error(error);
    reply({ ok: false, error: "CONFLICT" });
  }
}
