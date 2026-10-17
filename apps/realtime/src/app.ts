import type {
  ActionError,
  Ack,
  ClientToServerEvents,
  LiveCommand,
  LpOperation,
  MatchAction,
  MatchOutcome,
  ServerToClientEvents,
} from "@ygo/shared";
import {
  type Challenge,
  CHALLENGE_TTL_MS,
  type CommanderCommand,
  commanderQueueSize,
  type FormatId,
  type GameKind,
  isFormat,
  parseQueueMode,
  isFinal,
  JUDGE_EXTENSIONS_MIN,
  MAX_SPECTATORS,
  QUEUE_MODES,
  type QueueMode,
  type RoomRole,
} from "@ygo/shared";
import { prisma } from "@ygo/db";
import Fastify from "fastify";
import { Redis } from "ioredis";
import { timingSafeEqual } from "node:crypto";
import { Server, type Socket } from "socket.io";
import type { Authenticator, AuthUser } from "./auth.ts";
import type { RealtimeConfig } from "./config.ts";
import { MatchService } from "./matches/service.ts";
import { MatchTimers } from "./matches/timers.ts";
import { FriendService, type PresenceInfo } from "./friends/service.ts";
import { JudgeService } from "./judges/service.ts";
import { DEFAULT_MODE, MatchmakingQueue } from "./matchmaking/queue.ts";
import { displayedRating } from "./matches/ratings.ts";
import { SpectatorChat } from "./spectators/chat.ts";
import { iceServersFor } from "./turn.ts";

/**
 * `roles` : rôle de ce socket dans chaque salle de match rejointe (joueur ou judge spectateur).
 * `judgeGames` : jeux arbitrés par ce judge (abonné au tableau des appels) ; vide = tous.
 */
type SocketData = { user: AuthUser; roles: Record<string, RoomRole>; judgeGames?: GameKind[] };
type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type AppServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const userRoom = (userId: string) => `user:${userId}`;
const matchRoom = (matchId: string) => `match:${matchId}`;
const JUDGES_ROOM = "judges";
/** Statuts d'un match « en cours » pour la présence des amis et les spectateurs. */
const LIVE_STATUSES = ["READY_CHECK", "IN_PROGRESS", "RESULT_ENTRY", "AWAITING_CONFIRMATION"] as const;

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
    broadcast: (match) => {
      io.to(matchRoom(match.id)).emit("match:state", match);
      if (isFinal(match.status)) {
        void judges.closeForMatch(match.id).catch((error) => console.error(error));
        for (const player of match.players) publishPresence(player.id);
      }
    },
    notifyActiveMatch: (userId, matchId) =>
      io.to(userRoom(userId)).emit("session:active-match", matchId ? { matchId } : null),
  });
  const judges: JudgeService = new JudgeService({
    // Le chat est réservé aux joueurs et aux judges : les spectateurs ne le reçoivent pas.
    sendChat: async (message) => {
      for (const s of await io.in(matchRoom(message.matchId)).fetchSockets()) {
        if (s.data.roles[message.matchId] !== "spectator") s.emit("chat:message", message);
      }
    },
    refreshMatch: async (matchId) => {
      const match = await matches.get(matchId);
      if (match) io.to(matchRoom(matchId)).emit("match:state", match);
    },
    // Chaque judge ne reçoit que les appels des jeux qu'il arbitre.
    publishCalls: async (calls) => {
      for (const s of await io.in(JUDGES_ROOM).fetchSockets()) {
        const games = s.data.judgeGames ?? [];
        s.emit("judge:calls", games.length === 0 ? calls : calls.filter((c) => games.includes(c.game)));
      }
    },
  });
  const timers = new MatchTimers(timerConnection, config.redisPrefix, async ({ matchId, kind }) => {
    const result = await matches.apply(matchId, { type: kind });
    if (!result.ok && result.error === "TOO_EARLY") return { retryInMs: 250 };
  });
  const queue = new MatchmakingQueue(redis, config.redisPrefix);
  const spectatorChat = new SpectatorChat(redis, config.redisPrefix);

  // ─── Amis : présence, messages privés, défis ────────────────────────
  const isOnline = (userId: string) => (io.sockets.adapter.rooms.get(userRoom(userId))?.size ?? 0) > 0;
  const friends: FriendService = new FriendService({
    presenceOf: async (userIds) => {
      const live = await prisma.match.findMany({
        where: { status: { in: [...LIVE_STATUSES] }, seats: { some: { userId: { in: userIds } } } },
        select: { id: true, seats: { select: { userId: true, user: { select: { allowSpectators: true } } } } },
      });
      const result = new Map<string, PresenceInfo>();
      for (const id of userIds) {
        const match = live.find((m) => m.seats.some((s) => s.userId === id));
        if (!match) {
          result.set(id, { presence: isOnline(id) ? "ONLINE" : "OFFLINE", matchId: null, spectate: null });
          continue;
        }
        const spectate = match.seats.some((s) => !s.user.allowSpectators)
            ? "SPECTATORS_DISABLED"
            : (await spectatorsIn(match.id)).size >= MAX_SPECTATORS
              ? "SPECTATORS_FULL"
              : "OK";
        result.set(id, { presence: "IN_MATCH", matchId: match.id, spectate });
      }
      return result;
    },
    notifyChanged: (userId) => io.to(userRoom(userId)).emit("friends:changed"),
    sendMessage: (message) => io.to([userRoom(message.fromId), userRoom(message.toId)]).emit("dm:message", message),
  });
  /** Prévient les amis d'un joueur que sa présence a changé (connexion, déconnexion, début ou fin de match). */
  const publishPresence = (userId: string) => {
    void friends
      .friendIds(userId)
      .then((ids) => ids.forEach((id) => io.to(userRoom(id)).emit("friends:changed")))
      .catch((error) => console.error(error));
  };
  const challengeKey = (fromId: string, toId: string) => `${config.redisPrefix}:challenge:${fromId}:${toId}`;

  /** Crée un match et y envoie ses joueurs (matchmaking ou défi accepté). */
  const startMatch = async (players: string[], kind: { format: FormatId; ranked: boolean }) => {
    const match =
      kind.format === "MTG_COMMANDER"
        ? await matches.createCommander(players)
        : await matches.create(players[0], players[1], kind.ranked, kind.format);
    for (const userId of players) {
      io.to(userRoom(userId)).emit("queue:status", { inQueue: false });
      io.to(userRoom(userId)).emit("match:found", { matchId: match.id });
      io.to(userRoom(userId)).emit("session:active-match", { matchId: match.id });
      publishPresence(userId);
    }
    return match;
  };

  /** Commander : chaque joueur d'une file reçoit le nombre de joueurs en attente (« 2 / 4 »). */
  const publishQueueSize = async (mode: QueueMode) => {
    if (!commanderQueueSize(mode)) return;
    for (const member of await queue.members(mode)) io.to(userRoom(member)).emit("queue:status", await queue.status(member));
  };
  /** Retire un joueur de toute file d'attente (et met à jour le compteur de sa file Commander). */
  const leaveQueue = async (userId: string) => {
    const before = await queue.status(userId);
    await queue.leave(userId);
    if (before.inQueue) await publishQueueSize(before.mode);
  };

  // ─── Spectateurs ─────────────────────────────────────────────────────
  /** Spectateurs (personnes distinctes) présents dans la salle d'un match. */
  const spectatorsIn = async (matchId: string) => {
    const ids = new Set<string>();
    for (const s of await io.in(matchRoom(matchId)).fetchSockets()) {
      if (s.data.roles[matchId] === "spectator") ids.add(s.data.user.id);
    }
    return ids;
  };
  const publishSpectators = async (matchId: string) => {
    io.to(matchRoom(matchId)).emit("match:spectators", { matchId, count: (await spectatorsIn(matchId)).size });
  };

  /** Un membre peut regarder un match en cours si les deux joueurs l'acceptent et qu'il reste de la place. */
  const canSpectate = async (matchId: string, userId: string): Promise<{ ok: true } | { ok: false; error: ActionError }> => {
    const [viewer, match] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { username: true } }),
      prisma.match.findUnique({
        where: { id: matchId },
        select: { status: true, seats: { select: { user: { select: { allowSpectators: true } } } } },
      }),
    ]);
    if (!viewer?.username) return { ok: false, error: "PROFILE_INCOMPLETE" };
    if (!match || isFinal(match.status)) return { ok: false, error: "NOT_FOUND" };
    if (match.seats.some((s) => !s.user.allowSpectators)) return { ok: false, error: "SPECTATORS_DISABLED" };
    const present = await spectatorsIn(matchId);
    if (!present.has(userId) && present.size >= MAX_SPECTATORS) return { ok: false, error: "SPECTATORS_FULL" };
    return { ok: true };
  };

  /** Quitte la salle d'un match : présence et nombre de spectateurs mis à jour. */
  const leaveRoom = async (socket: AppSocket, matchId: string) => {
    const room = matchRoom(matchId);
    const role = socket.data.roles[matchId] ?? "player";
    await socket.leave(room);
    delete socket.data.roles[matchId];
    const userId = socket.data.user.id;
    const stillThere = (await io.in(room).fetchSockets()).some((s) => s.data.user.id === userId);
    if (!stillThere) io.to(room).emit("rtc:peer", { matchId, userId, present: false, role });
    if (role === "spectator") await publishSpectators(matchId);
  };

  // ─── Authentification de la connexion WebSocket ───────────────────────
  io.use(async (socket, next) => {
    try {
      const user = await authenticate(socket.handshake.headers.cookie ?? "");
      if (!user) return next(new Error("UNAUTHORIZED"));
      socket.data.user = user;
      socket.data.roles = {};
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
    // Premier onglet ouvert : les amis le voient en ligne.
    if (io.sockets.adapter.rooms.get(userRoom(userId))?.size === 1) publishPresence(userId);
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

    socket.on("queue:join", (payload, ack) =>
      handle(ack, async () => {
        const mode = QUEUE_MODES.find((m) => m === payload?.mode) ?? DEFAULT_MODE;
        const before = await queue.status(userId);
        const result = await queue.join(userId, await matches.findActiveMatchId(userId), mode);
        if (!result.ok) return result;
        io.to(userRoom(userId)).emit("queue:status", result.status);
        await publishQueueSize(mode);
        if (before.inQueue && before.mode !== mode) await publishQueueSize(before.mode);
        return { ok: true, data: result.status };
      }),
    );

    socket.on("queue:leave", (ack) =>
      handle(ack, async () => {
        const before = await queue.status(userId);
        const status = await queue.leave(userId);
        io.to(userRoom(userId)).emit("queue:status", status);
        if (before.inQueue) await publishQueueSize(before.mode);
        return { ok: true, data: status };
      }),
    );

    socket.on("match:join", (payload, ack) =>
      handle(ack, async () => {
        const matchId = String(payload?.matchId ?? "");
        // Joueur du match, judge / admin, ou membre spectateur (si les joueurs l'acceptent et qu'il reste de la place).
        let role: RoomRole | null = await judges.accessTo(userId, matchId);
        if (!role) {
          const access = await canSpectate(matchId, userId);
          if (!access.ok) return access;
          role = "spectator";
        }
        const room = matchRoom(matchId);
        socket.data.roles[matchId] = role;
        await socket.join(room);
        // Présence : on prévient les autres, et on indique au nouvel arrivant qui est déjà là.
        socket.to(room).emit("rtc:peer", { matchId, userId, present: true, role });
        const others = new Map<string, RoomRole>();
        for (const s of await io.in(room).fetchSockets()) {
          if (s.data.user.id !== userId) others.set(s.data.user.id, s.data.roles[matchId] ?? "player");
        }
        for (const [other, otherRole] of others) socket.emit("rtc:peer", { matchId, userId: other, present: true, role: otherRole });
        if (role === "spectator") await publishSpectators(matchId);
        else socket.emit("match:spectators", { matchId, count: (await spectatorsIn(matchId)).size });
        return { ok: true, data: (await matches.get(matchId))! };
      }),
    );

    socket.on("match:leave", (payload) => {
      const matchId = String(payload?.matchId ?? "");
      if (socket.rooms.has(matchRoom(matchId))) void leaveRoom(socket, matchId).catch((error) => console.error(error));
    });

    socket.on("watch:list", (ack) =>
      handle(ack, async () => {
        const live = await prisma.match.findMany({
          where: {
            status: { in: [...LIVE_STATUSES] },
            // Visible seulement si tous les joueurs acceptent les spectateurs.
            seats: { none: { user: { allowSpectators: false } } },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            game: true,
            format: true,
            status: true,
            ranked: true,
            startedAt: true,
            endsAt: true,
            live: true,
            seats: {
              orderBy: { seat: "asc" },
              select: { user: { select: { username: true, displayUsername: true, ratings: { select: { format: true, rating: true } } } } },
            },
          },
        });
        const summaries = await Promise.all(
          live.map(async (m) => {
            const count = (await spectatorsIn(m.id)).size;
            const commander = m.format === "MTG_COMMANDER";
            const games = commander ? ([0, 0] as [number, number]) : ((m.live as { games?: [number, number] } | null)?.games ?? [0, 0]);
            const lives = commander ? ((m.live as { seats?: { life: number }[] } | null)?.seats ?? []).map((s) => s.life) : null;
            const players = m.seats.map(({ user: p }) => ({
              username: p.displayUsername ?? p.username ?? "?",
              rating: displayedRating(p.ratings, m.format),
            }));
            return {
              id: m.id,
              game: m.game,
              format: m.format,
              status: m.status,
              ranked: m.ranked,
              players,
              lives,
              averageRating: Math.round(players.reduce((sum, p) => sum + p.rating, 0) / Math.max(1, players.length)),
              games,
              startedAt: m.startedAt?.toISOString() ?? null,
              endsAt: m.endsAt?.toISOString() ?? null,
              spectators: count,
              full: count >= MAX_SPECTATORS,
            };
          }),
        );
        // Les affiches les plus relevées en premier.
        return { ok: true, data: summaries.sort((a, b) => b.averageRating - a.averageRating) };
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
    // Canal « duel » entre joueurs, « spectate » entre un joueur et un judge (signal adressé à `to`).
    socket.on("rtc:signal", async (payload) => {
      const matchId = String(payload?.matchId ?? "");
      const room = matchRoom(matchId);
      if (!socket.rooms.has(room) || !payload?.signal) return;
      const relay = {
        matchId,
        from: userId,
        signal: payload.signal,
        channel: payload.channel === "spectate" ? ("spectate" as const) : ("duel" as const),
        ...(typeof payload.to === "string" && { to: payload.to }),
      };
      if (!relay.to) return void socket.to(room).emit("rtc:signal", relay);
      for (const s of await io.in(room).fetchSockets()) if (s.data.user.id === relay.to) s.emit("rtc:signal", relay);
    });

    // ─── Amis, messages privés et défis ─────────────────────────────────
    const otherId = (payload: { userId?: unknown } | undefined) => String(payload?.userId ?? "");
    socket.on("friends:list", (ack) => handle(ack, async () => ({ ok: true, data: await friends.list(userId) })));
    socket.on("friends:request", (payload, ack) => handle(ack, () => friends.request(userId, payload?.username)));
    socket.on("friends:respond", (payload, ack) =>
      handle(ack, () => friends.respond(userId, otherId(payload), payload?.accept === true)),
    );
    socket.on("friends:remove", (payload, ack) => handle(ack, () => friends.remove(userId, otherId(payload))));
    socket.on("dm:history", (payload, ack) => handle(ack, () => friends.history(userId, otherId(payload))));
    socket.on("dm:send", (payload, ack) => handle(ack, () => friends.send(userId, otherId(payload), payload?.body)));
    socket.on("dm:read", (payload) => void friends.markRead(userId, otherId(payload)).catch((error) => console.error(error)));

    // Défi en duel non classé : valable CHALLENGE_TTL_MS, entre amis connectés et libres.
    socket.on("challenge:send", (payload, ack) =>
      handle(ack, async () => {
        const toId = otherId(payload);
        if (!(await friends.areFriends(userId, toId))) return { ok: false, error: "NOT_FRIENDS" };
        if (!isOnline(toId)) return { ok: false, error: "FRIEND_OFFLINE" };
        if (await matches.findActiveMatchId(userId)) return { ok: false, error: "IN_MATCH" };
        if (await matches.findActiveMatchId(toId)) return { ok: false, error: "FRIEND_BUSY" };
        const me = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { username: true, displayUsername: true } });
        const challenge: Challenge = {
          fromId: userId,
          fromName: me.displayUsername ?? me.username ?? "?",
          toId,
          expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(),
          // Format du défieur, toujours en non classé (Commander : partie à 2 joueurs).
          format: isFormat(payload?.format) ? payload.format : "YGO_STANDARD",
        };
        await redis.set(challengeKey(userId, toId), JSON.stringify(challenge), "PX", CHALLENGE_TTL_MS);
        io.to(userRoom(toId)).emit("challenge:received", challenge);
        return { ok: true, data: challenge };
      }),
    );
    socket.on("challenge:cancel", (payload) => {
      const toId = otherId(payload);
      void redis
        .del(challengeKey(userId, toId))
        .then((deleted) => {
          if (deleted) io.to(userRoom(toId)).emit("challenge:closed", { fromId: userId, toId, reason: "CANCELLED" });
        })
        .catch((error) => console.error(error));
    });
    socket.on("challenge:respond", (payload, ack) =>
      handle(ack, async () => {
        const fromId = otherId(payload);
        // Lecture et suppression atomiques : un défi n'est accepté qu'une fois.
        const pending = await redis.getdel(challengeKey(fromId, userId));
        if (!pending) return { ok: false, error: "CHALLENGE_EXPIRED" };
        if (payload?.accept !== true) {
          io.to(userRoom(fromId)).emit("challenge:closed", { fromId, toId: userId, reason: "DECLINED" });
          return { ok: true, data: { matchId: null } };
        }
        if (await matches.findActiveMatchId(userId)) return { ok: false, error: "IN_MATCH" };
        if (await matches.findActiveMatchId(fromId)) return { ok: false, error: "FRIEND_BUSY" };
        await Promise.all([leaveQueue(fromId), leaveQueue(userId)]);
        const { format } = JSON.parse(pending) as Challenge;
        const match = await startMatch([fromId, userId], { format: isFormat(format) ? format : "YGO_STANDARD", ranked: false });
        io.to(userRoom(fromId)).emit("challenge:closed", { fromId, toId: userId, reason: "ACCEPTED", matchId: match.id });
        return { ok: true, data: { matchId: match.id } };
      }),
    );

    // ─── Chat des spectateurs (jamais transmis aux joueurs) ───
    // Ouvert aussi aux judges et admins présents dans la salle, qui peuvent ainsi le modérer.
    const watching = (matchId: string) => {
      const role = socket.data.roles[matchId];
      return role === "spectator" || role === "judge";
    };
    socket.on("watch:chat-history", (payload, ack) =>
      handle(ack, async () => {
        const matchId = String(payload?.matchId ?? "");
        if (!watching(matchId)) return { ok: false, error: "FORBIDDEN" };
        return { ok: true, data: await spectatorChat.history(matchId) };
      }),
    );
    socket.on("watch:chat-send", (payload, ack) =>
      handle(ack, async () => {
        const matchId = String(payload?.matchId ?? "");
        if (!watching(matchId)) return { ok: false, error: "FORBIDDEN" };
        const result = await spectatorChat.add(matchId, userId, payload?.body);
        if (!result.ok) return result;
        for (const s of await io.in(matchRoom(matchId)).fetchSockets()) {
          if (s.data.roles[matchId] && s.data.roles[matchId] !== "player") s.emit("watch:chat-message", result.data);
        }
        return { ok: true, data: undefined };
      }),
    );

    // ─── Chat et appels aux judges ─────────────────────────────────────
    socket.on("chat:history", (payload, ack) => handle(ack, () => judges.history(String(payload?.matchId ?? ""), userId)));
    socket.on("chat:send", (payload, ack) => handle(ack, () => judges.send(String(payload?.matchId ?? ""), userId, payload?.body)));
    socket.on("judge:call", (payload, ack) => handle(ack, () => judges.call(String(payload?.matchId ?? ""), userId)));

    socket.on("judge:subscribe", (ack) =>
      handle(ack, async () => {
        if (!(await judges.isJudge(userId))) return { ok: false, error: "FORBIDDEN" };
        // Jeux arbitrés relus à chaque abonnement (le judge le renouvelle après avoir changé son choix).
        const { judgeGames } = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { judgeGames: true } });
        socket.data.judgeGames = judgeGames;
        await socket.join(JUDGES_ROOM);
        const calls = await judges.openCalls();
        return { ok: true, data: judgeGames.length === 0 ? calls : calls.filter((c) => judgeGames.includes(c.game)) };
      }),
    );
    socket.on("judge:take", (payload, ack) => handle(ack, () => judges.take(String(payload?.callId ?? ""), userId)));
    socket.on("judge:close", (payload, ack) => handle(ack, () => judges.close(String(payload?.callId ?? ""), userId)));

    /** Action d'un judge sur un match : il doit avoir pris l'appel en cours (ou être admin). */
    const judgeAction =
      <P extends { matchId: string }>(run: (matchId: string, payload: P) => Promise<HandlerResult<undefined>>) =>
      (payload: P, ack: Ack) =>
        handle(ack, async () => {
          const matchId = String(payload?.matchId ?? "");
          if (!(await judges.canAct(userId, matchId))) return { ok: false, error: "FORBIDDEN" };
          return run(matchId, payload);
        });
    const done = async (matchId: string, result: { ok: boolean; error?: string }, announce: string) => {
      if (!result.ok) return result as HandlerResult<undefined>;
      await judges.system(matchId, announce);
      return { ok: true as const, data: undefined };
    };
    const playerNames = async (matchId: string) => (await matches.get(matchId))!.players.map((p) => p.username);

    socket.on(
      "judge:extend",
      judgeAction(async (matchId, { minutes }: { matchId: string; minutes: number }) => {
        if (!(JUDGE_EXTENSIONS_MIN as readonly number[]).includes(minutes)) return { ok: false, error: "INVALID_DECLARATION" };
        const result = await matches.apply(matchId, { type: "JUDGE_EXTEND", ms: minutes * 60_000 }, userId);
        return done(matchId, result, `Le judge accorde ${minutes} minute${minutes > 1 ? "s" : ""} supplémentaire${minutes > 1 ? "s" : ""}.`);
      }),
    );
    socket.on(
      "judge:set-live",
      judgeAction(async (matchId, { lp, games }: { matchId: string; lp: [number, number]; games: [number, number] }) => {
        const pair = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number");
        if (!pair(lp) || !pair(games)) return { ok: false, error: "INVALID_LP" };
        const result = await matches.applyJudgeLive(matchId, userId, { type: "JUDGE_SET", lp: [lp[0], lp[1]], games: [games[0], games[1]] });
        const [a, b] = await playerNames(matchId);
        return done(matchId, result, `Le judge corrige : ${a} ${lp[0]} PV, ${b} ${lp[1]} PV — manches ${games[0]}-${games[1]}.`);
      }),
    );
    socket.on(
      "judge:game-loss",
      judgeAction(async (matchId, { slot }: { matchId: string; slot: 0 | 1 }) => {
        if (slot !== 0 && slot !== 1) return { ok: false, error: "INVALID_LP" };
        const result = await matches.applyJudgeLive(matchId, userId, { type: "GAME_LOST", slot });
        const names = await playerNames(matchId);
        return done(matchId, result, `Le judge inflige une perte de manche à ${names[slot]}.`);
      }),
    );
    socket.on(
      "judge:decide",
      judgeAction(async (matchId, { outcome }: { matchId: string; outcome: MatchOutcome }) => {
        if (!["P1_WIN", "P2_WIN", "DOUBLE_LOSS"].includes(outcome)) return { ok: false, error: "INVALID_DECLARATION" };
        const [a, b] = await playerNames(matchId);
        const label = outcome === "P1_WIN" ? `victoire de ${a}` : outcome === "P2_WIN" ? `victoire de ${b}` : "défaite des deux joueurs";
        // Annoncé avant la décision : une fois le match clos, l'appel est fermé automatiquement.
        await judges.system(matchId, `Décision du judge : ${label}.`);
        const result = await matches.apply(matchId, { type: "JUDGE_DECISION", outcome }, userId);
        return result.ok ? { ok: true, data: undefined } : result;
      }),
    );

    // ─── Commander : décisions et corrections du judge ──────────────────
    socket.on(
      "judge:commander-set",
      judgeAction(
        async (matchId, p: { matchId: string; seat: number; life: number; poison: number; commanderDamage: number[] }) => {
          const action = { type: "JUDGE_SET" as const, seat: p.seat, life: p.life, poison: p.poison, commanderDamage: p.commanderDamage };
          const result = await matches.applyCommanderJudgeLive(matchId, userId, action);
          const name = (await playerNames(matchId))[p.seat] ?? "?";
          return done(matchId, result, `Le judge corrige les compteurs de ${name} : ${p.life} PV, ${p.poison} poison.`);
        },
      ),
    );
    socket.on(
      "judge:commander-decide",
      judgeAction(async (matchId, { winnerId }: { matchId: string; winnerId: string | null }) => {
        const match = await matches.get(matchId);
        if (match?.format !== "MTG_COMMANDER") return { ok: false, error: "WRONG_STATUS" };
        const winner = match.players.find((p) => p.id === winnerId);
        if (winnerId !== null && !winner) return { ok: false, error: "INVALID_DECLARATION" };
        await judges.system(matchId, `Décision du judge : ${winner ? `victoire de ${winner.username}` : "partie nulle"}.`);
        const result = await matches.applyCommander(matchId, { type: "JUDGE_DECISION", winnerId }, userId);
        return result.ok ? { ok: true, data: undefined } : result;
      }),
    );

    // ─── Commander : compteurs et déclaration du vainqueur ─────────────
    socket.on("commander:action", (payload, ack) =>
      handle(ack, async () => {
        const command = parseCommanderCommand(payload?.command);
        if (!command) return { ok: false, error: "INVALID_LP" };
        const result = await matches.applyCommanderLive(String(payload?.matchId ?? ""), userId, command);
        return result.ok ? { ok: true, data: undefined } : result;
      }),
    );
    socket.on("commander:declare", (payload, ack) =>
      handle(ack, async () => {
        const winnerId = typeof payload?.winnerId === "string" ? payload.winnerId : null;
        const result = await matches.applyCommander(String(payload?.matchId ?? ""), { type: "DECLARE", userId, winnerId });
        return result.ok ? { ok: true, data: undefined } : result;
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

    // Mémorise les salles de match avant que Socket.IO ne les vide.
    let matchRooms: string[] = [];
    socket.on("disconnecting", () => {
      matchRooms = [...socket.rooms].filter((room) => room.startsWith("match:"));
    });

    socket.on("disconnect", async () => {
      // Un joueur qui ferme son dernier onglet quitte la file d'attente.
      const remaining = await io.in(userRoom(userId)).fetchSockets();
      if (remaining.length === 0) {
        await leaveQueue(userId);
        publishPresence(userId);
      }

      for (const room of matchRooms) {
        const matchId = room.slice("match:".length);
        const role = socket.data.roles[matchId] ?? "player";
        const stillThere = (await io.in(room).fetchSockets()).some((s) => s.data.user.id === userId);
        if (!stillThere) io.to(room).emit("rtc:peer", { matchId, userId, present: false, role });
        if (role === "spectator") await publishSpectators(matchId);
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

    // Commander : litige tranché par l'admin (vainqueur, partie nulle avec `winnerId: null`, ou annulation).
    internal.post<{ Params: { id: string }; Body: { winnerId?: string | null; cancel?: boolean; adminId?: string } }>(
      "/internal/matches/:id/resolve-commander",
      async (request, reply) => {
        const body = request.body ?? {};
        const resolution = body.cancel ? ("CANCEL" as const) : { winnerId: typeof body.winnerId === "string" ? body.winnerId : null };
        const result = await matches.applyCommander(request.params.id, { type: "ADMIN_RESOLVE", resolution }, body.adminId);
        return reply.code(result.ok ? 200 : 409).send(result.ok ? { ok: true } : result);
      },
    );

    // Annulation d'un match non terminé, quelle que soit sa phase.
    internal.post<MatchParams>("/internal/matches/:id/cancel", async (request, reply) => {
      const result = await matches.apply(request.params.id, { type: "ADMIN_CANCEL" }, request.body?.adminId);
      return reply.code(result.ok ? 200 : 409).send(result.ok ? { ok: true } : result);
    });

    // Jeux arbitrés changés par la modération : appliqués tout de suite aux onglets abonnés du judge
    // (liste des appels et alerte de l'en-tête), sans qu'il ait à recharger.
    internal.post<{ Params: { id: string } }>("/internal/users/:id/judge-games", async (request) => {
      const user = await prisma.user.findUnique({ where: { id: request.params.id }, select: { judgeGames: true } });
      if (!user) return { ok: true };
      const calls = await judges.openCalls();
      const visible = user.judgeGames.length === 0 ? calls : calls.filter((c) => user.judgeGames.includes(c.game));
      for (const s of await io.in(userRoom(request.params.id)).fetchSockets()) {
        if (!s.rooms.has(JUDGES_ROOM)) continue;
        s.data.judgeGames = user.judgeGames;
        s.emit("judge:calls", visible);
      }
      return { ok: true };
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
      for (const { players, mode } of await queue.takeMatches(config.matchmakingTickMs * 5)) {
        try {
          const { format, ranked, players: size } = parseQueueMode(mode);
          const commander = size !== null;
          await startMatch(players, { format, ranked });
          if (!commander) await queue.rememberOpponents(players[0], players[1]);
        } catch (error) {
          console.error("Création de match impossible", error);
          await Promise.all(players.map((p) => queue.requeue(p, Date.now(), mode)));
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
    judges,
    friends,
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

/** Commander : valide une commande de compteurs reçue du client (les bornes sont vérifiées par `applyCommanderLive`). */
function parseCommanderCommand(raw: unknown): CommanderCommand | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as { type?: unknown; amount?: unknown; from?: unknown };
  const amount = typeof c.amount === "number" ? c.amount : NaN;
  switch (c.type) {
    case "UNDO":
    case "CONCEDE":
      return { type: c.type };
    case "LIFE":
    case "POISON":
      return Number.isFinite(amount) ? { type: c.type, amount } : null;
    case "COMMANDER":
      return Number.isFinite(amount) && typeof c.from === "number" ? { type: "COMMANDER", from: c.from, amount } : null;
    default:
      return null;
  }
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
