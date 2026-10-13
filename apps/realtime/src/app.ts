import type { ActionError, Ack, ClientToServerEvents, MatchAction, ServerToClientEvents } from "@ygo/shared";
import Fastify from "fastify";
import { Redis } from "ioredis";
import { Server, type Socket } from "socket.io";
import type { Authenticator, AuthUser } from "./auth.ts";
import type { RealtimeConfig } from "./config.ts";
import { MatchService } from "./matches/service.ts";
import { MatchTimers } from "./matches/timers.ts";
import { MatchmakingQueue } from "./matchmaking/queue.ts";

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
        await socket.join(matchRoom(matchId));
        return { ok: true, data: (await matches.get(matchId))! };
      }),
    );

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

    // Un joueur qui ferme son dernier onglet quitte la file d'attente.
    socket.on("disconnect", async () => {
      const remaining = await io.in(userRoom(userId)).fetchSockets();
      if (remaining.length === 0) await queue.leave(userId);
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
