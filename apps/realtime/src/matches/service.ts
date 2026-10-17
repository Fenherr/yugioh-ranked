import { type Prisma, prisma } from "@ygo/db";
import {
  type ActionError,
  type AnyMatch,
  applyCommanderLive,
  applyLive,
  type CommanderAction,
  type CommanderCommand,
  type CommanderLiveAction,
  commanderSurvivor,
  commanderTransition,
  type DuelFormatId,
  FORMATS,
  initialCommanderLive,
  inflateForInactivity,
  initialLiveState,
  type LiveAction,
  type LiveCommand,
  type LiveState,
  isFinal,
  type MatchAction,
  type MatchOutcome,
  type MatchState,
  QUEUE_COOLDOWN_MS,
  rateMatch,
  READY_FAILS_LIMIT,
  READY_FAILS_WINDOW_MS,
  type Score,
  type TimerKind,
  type Timings,
  transition,
} from "@ygo/shared";
import { ratingIn } from "./ratings.ts";
import { matchInclude, type MatchRow, publicJudgeCall, publicPlayer, readCommanderLive, toCommanderPublic, toCommanderState } from "./commander.ts";

const MAX_ATTEMPTS = 5;

export type ActionResult = { ok: true; match: AnyMatch } | { ok: false; error: ActionError };

export type MatchServiceDeps = {
  timings: Timings;
  scheduleTimer: (matchId: string, kind: TimerKind, at: Date) => Promise<void>;
  /** Diffuse le nouvel état aux joueurs présents dans la salle. */
  broadcast: (match: AnyMatch) => void;
  /** Prévient un joueur qu'il n'a plus (ou a de nouveau) un match actif. */
  notifyActiveMatch: (userId: string, matchId: string | null) => void;
};

const ACTIVE_STATUSES = ["READY_CHECK", "IN_PROGRESS", "RESULT_ENTRY", "AWAITING_CONFIRMATION", "DISPUTED"] as const;

export class MatchService {
  constructor(private readonly deps: MatchServiceDeps) {}

  /** Crée un duel (Bo3) entre deux joueurs dans un format 1 contre 1 et lance le ready check. */
  async create(player1Id: string, player2Id: string, ranked = true, format: DuelFormatId = "YGO_STANDARD"): Promise<AnyMatch> {
    const readyDeadline = new Date(Date.now() + this.deps.timings.readyCheck);
    const row = await prisma.match.create({
      data: {
        player1Id,
        player2Id,
        ranked: ranked && FORMATS[format].ranked,
        game: FORMATS[format].game,
        format,
        live: initialLiveState(FORMATS[format].startingLp) as unknown as Prisma.InputJsonValue,
        readyDeadline,
        seats: { create: [{ seat: 0, userId: player1Id }, { seat: 1, userId: player2Id }] },
        events: { create: { type: "CREATED" } },
      },
      include: matchInclude,
    });
    await this.deps.scheduleTimer(row.id, "READY_TIMEOUT", readyDeadline);
    return toPublic(row, this.deps.timings.match);
  }

  /**
   * Crée une partie de Commander (2 à 4 joueurs, jamais classée) et lance le ready check.
   * Les deux premiers sièges sont aussi enregistrés comme player1 / player2 (colonnes obligatoires).
   */
  async createCommander(userIds: string[]): Promise<AnyMatch> {
    const readyDeadline = new Date(Date.now() + this.deps.timings.readyCheck);
    const row = await prisma.match.create({
      data: {
        game: "MAGIC",
        format: "MTG_COMMANDER",
        playerCount: userIds.length,
        player1Id: userIds[0],
        player2Id: userIds[1],
        ranked: false,
        readyDeadline,
        live: initialCommanderLive(userIds.length) as unknown as Prisma.InputJsonValue,
        seats: { create: userIds.map((userId, seat) => ({ seat, userId })) },
        events: { create: { type: "CREATED", payload: { format: "MTG_COMMANDER", players: userIds.length } } },
      },
      include: matchInclude,
    });
    await this.deps.scheduleTimer(row.id, "READY_TIMEOUT", readyDeadline);
    return toPublic(row, this.deps.timings.match);
  }

  async get(matchId: string): Promise<AnyMatch | null> {
    const row = await prisma.match.findUnique({ where: { id: matchId }, include: matchInclude });
    return row ? toPublic(row, this.deps.timings.match) : null;
  }

  async isPlayer(matchId: string, userId: string) {
    const count = await prisma.matchSeat.count({ where: { matchId, userId } });
    return count > 0;
  }

  async findActiveMatchId(userId: string): Promise<string | null> {
    const match = await prisma.match.findFirst({
      where: { status: { in: [...ACTIVE_STATUSES] }, seats: { some: { userId } } },
      select: { id: true },
      orderBy: { createdAt: "desc" },
    });
    return match?.id ?? null;
  }

  /**
   * Applique une action (joueur ou minuteur) : calcule la transition, l'écrit en base avec un verrou
   * optimiste (champ `version`), met à jour les cotes si le match se termine, puis programme le minuteur suivant.
   */
  async apply(matchId: string, action: MatchAction, actorId?: string): Promise<ActionResult> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const row = await prisma.match.findUnique({ where: { id: matchId }, include: matchInclude });
      if (!row) return { ok: false, error: "NOT_FOUND" };
      if (row.format === "MTG_COMMANDER") {
        // Actions communes aux deux jeux (prêt, confirmation, minuteurs, annulation admin) : même nom, même forme.
        const shared = ["READY", "CONFIRM", "DISPUTE", "READY_TIMEOUT", "CONFIRMATION_TIMEOUT", "ADMIN_CANCEL"];
        if (!shared.includes(action.type)) return { ok: false, error: "WRONG_STATUS" };
        return this.applyCommander(matchId, action as CommanderAction, actorId);
      }

      const now = new Date();
      const result = transition(toState(row), action, now, this.deps.timings);
      if (!result.ok) return result;

      const committed = await prisma.$transaction(async (tx) => {
        const { count } = await tx.match.updateMany({
          where: { id: matchId, version: row.version },
          data: { ...result.patch, version: { increment: 1 } },
        });
        if (count === 0) return false;
        await tx.matchEvent.create({
          data: {
            matchId,
            // Auteur de l'action : le joueur, ou l'administrateur pour une décision d'arbitrage.
            userId: "userId" in action ? action.userId : (actorId ?? null),
            type: action.type,
            payload: actionPayload(action),
          },
        });
        if (result.rated && row.ranked) await applyRatings(tx, row, result.rated, now);
        return true;
      });
      if (!committed) continue; // un autre événement est passé entre-temps : on recommence

      if (result.timer) await this.deps.scheduleTimer(matchId, result.timer.kind, result.timer.at);

      const match = (await this.get(matchId))!;
      this.deps.broadcast(match);

      if (isFinal(match.status)) {
        for (const player of match.players) this.deps.notifyActiveMatch(player.id, null);
        if (match.cancelReason === "READY_TIMEOUT") await this.applyReadyCooldowns(row, now);
      }
      return { ok: true, match };
    }
    return { ok: false, error: "CONFLICT" };
  }

  /** Transition d'une partie de Commander : même principe que `apply` (verrou optimiste, journal, minuteurs). */
  async applyCommander(matchId: string, action: CommanderAction, actorId?: string): Promise<ActionResult> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const row = await prisma.match.findUnique({ where: { id: matchId }, include: matchInclude });
      if (!row) return { ok: false, error: "NOT_FOUND" };
      if (row.format !== "MTG_COMMANDER") return { ok: false, error: "WRONG_STATUS" };

      const now = new Date();
      const result = commanderTransition(toCommanderState(row), action, now, this.deps.timings);
      if (!result.ok) return result;
      const { readyUserId, ...patch } = result.patch;

      const committed = await prisma.$transaction(async (tx) => {
        const { count } = await tx.match.updateMany({
          where: { id: matchId, version: row.version },
          data: { ...patch, version: { increment: 1 } },
        });
        if (count === 0) return false;
        if (readyUserId) await tx.matchSeat.update({ where: { matchId_userId: { matchId, userId: readyUserId } }, data: { ready: true } });
        await tx.matchEvent.create({
          data: {
            matchId,
            userId: "userId" in action ? action.userId : (actorId ?? null),
            type: action.type,
            payload: commanderPayload(action),
          },
        });
        return true;
      });
      if (!committed) continue;

      if (result.timer) await this.deps.scheduleTimer(matchId, result.timer.kind, result.timer.at);
      const match = (await this.get(matchId))!;
      this.deps.broadcast(match);
      if (isFinal(match.status)) {
        for (const player of match.players) this.deps.notifyActiveMatch(player.id, null);
        if (match.cancelReason === "READY_TIMEOUT") await this.applyReadyCooldowns(row, now);
      }
      return { ok: true, match };
    }
    return { ok: false, error: "CONFLICT" };
  }

  /**
   * Commander : un joueur modifie ses propres compteurs (ou abandonne). Si son abandon ne laisse
   * plus qu'un joueur en jeu, la partie se termine sur la victoire de ce dernier.
   */
  async applyCommanderLive(matchId: string, userId: string, command: CommanderCommand): Promise<ActionResult> {
    const result = await this.updateCommanderLive(matchId, userId, ["IN_PROGRESS"], `COMMANDER_${command.type}`, command, (row) => {
      const seat = row.seats.find((s) => s.userId === userId);
      return seat ? ({ ...command, seat: seat.seat } as CommanderLiveAction) : "NOT_A_PLAYER";
    });
    if (!result.ok || command.type !== "CONCEDE" || result.match.format !== "MTG_COMMANDER") return result;
    const survivor = commanderSurvivor(result.match.live);
    if (survivor === null) return result;
    const conceded = result.match.live.seats.filter((s) => s.conceded).length;
    // Victoire automatique seulement si tous les autres ont abandonné (un compteur à 0 peut encore être corrigé).
    if (conceded !== result.match.playerCount - 1) return result;
    return this.applyCommander(matchId, { type: "LAST_STANDING", winnerId: result.match.players[survivor].id }, userId);
  }

  /** Commander : correction des compteurs d'un joueur par un judge (droits vérifiés par l'appelant). */
  async applyCommanderJudgeLive(matchId: string, judgeId: string, action: CommanderLiveAction): Promise<ActionResult> {
    return this.updateCommanderLive(matchId, judgeId, ["IN_PROGRESS", "AWAITING_CONFIRMATION"], `JUDGE_${action.type}`, action, () => action);
  }

  private async updateCommanderLive(
    matchId: string,
    actorId: string,
    statuses: MatchState["status"][],
    eventType: string,
    eventPayload: object,
    buildAction: (row: { seats: { seat: number; userId: string }[] }) => CommanderLiveAction | ActionError,
  ): Promise<ActionResult> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const row = await prisma.match.findUnique({
        where: { id: matchId },
        select: { format: true, status: true, playerCount: true, live: true, liveVersion: true, seats: { select: { seat: true, userId: true } } },
      });
      if (!row) return { ok: false, error: "NOT_FOUND" };
      if (row.format !== "MTG_COMMANDER") return { ok: false, error: "WRONG_STATUS" };
      const action = buildAction(row);
      if (typeof action === "string") return { ok: false, error: action };
      if (!statuses.includes(row.status)) return { ok: false, error: "WRONG_STATUS" };

      const result = applyCommanderLive(readCommanderLive(row), action, new Date());
      if (!result.ok) return result;

      const committed = await prisma.$transaction(async (tx) => {
        const { count } = await tx.match.updateMany({
          where: { id: matchId, liveVersion: row.liveVersion, status: row.status },
          data: { live: result.live as unknown as Prisma.InputJsonValue, liveVersion: { increment: 1 } },
        });
        if (count === 0) return false;
        const seat = result.live.seats[action.seat];
        await tx.matchEvent.create({
          data: {
            matchId,
            userId: actorId,
            type: eventType,
            payload: { command: eventPayload, seat: action.seat, life: seat.life, poison: seat.poison, commanderDamage: seat.commanderDamage } as Prisma.InputJsonValue,
          },
        });
        return true;
      });
      if (!committed) continue;

      const match = (await this.get(matchId))!;
      this.deps.broadcast(match);
      return { ok: true, match };
    }
    return { ok: false, error: "CONFLICT" };
  }

  /**
   * Action d'un joueur sur ses PV / manches. Possible uniquement pendant le duel.
   */
  async applyLive(matchId: string, userId: string, command: LiveCommand): Promise<ActionResult> {
    return this.updateLive(matchId, userId, ["IN_PROGRESS"], command.type, command, (row) => {
      const slot = row.player1Id === userId ? 0 : row.player2Id === userId ? 1 : null;
      return slot === null ? "NOT_A_PLAYER" : ({ ...command, slot } as LiveAction);
    });
  }

  /**
   * Correction des PV / manches ou perte de manche infligée par un judge (droits vérifiés par l'appelant).
   * Possible pendant le duel et pendant la saisie du résultat.
   */
  async applyJudgeLive(matchId: string, judgeId: string, action: LiveAction): Promise<ActionResult> {
    return this.updateLive(matchId, judgeId, ["IN_PROGRESS", "RESULT_ENTRY"], `JUDGE_${action.type}`, action, () => action);
  }

  /** Verrou optimiste séparé (`liveVersion`) pour ne pas entrer en conflit avec les transitions du match. */
  private async updateLive(
    matchId: string,
    actorId: string,
    statuses: MatchState["status"][],
    eventType: string,
    eventPayload: object,
    buildAction: (row: { player1Id: string; player2Id: string }) => LiveAction | ActionError,
  ): Promise<ActionResult> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const row = await prisma.match.findUnique({
        where: { id: matchId },
        select: { format: true, status: true, player1Id: true, player2Id: true, live: true, liveVersion: true },
      });
      if (!row) return { ok: false, error: "NOT_FOUND" };
      if (row.format === "MTG_COMMANDER") return { ok: false, error: "WRONG_STATUS" };
      const action = buildAction(row);
      if (typeof action === "string") return { ok: false, error: action };
      if (!statuses.includes(row.status)) return { ok: false, error: "WRONG_STATUS" };

      const result = applyLive(readLive(row.live), action, new Date());
      if (!result.ok) return result;

      const committed = await prisma.$transaction(async (tx) => {
        const { count } = await tx.match.updateMany({
          where: { id: matchId, liveVersion: row.liveVersion, status: row.status },
          data: { live: result.state as unknown as Prisma.InputJsonValue, liveVersion: { increment: 1 } },
        });
        if (count === 0) return false;
        await tx.matchEvent.create({
          data: {
            matchId,
            userId: actorId,
            type: eventType,
            payload: { command: eventPayload, lp: result.state.lp, games: result.state.games } as Prisma.InputJsonValue,
          },
        });
        return true;
      });
      if (!committed) continue;

      const match = (await this.get(matchId))!;
      this.deps.broadcast(match);
      return { ok: true, match };
    }
    return { ok: false, error: "CONFLICT" };
  }

  /** Anti-abus : trop de ready checks ratés en une heure → file d'attente bloquée quelques minutes. */
  private async applyReadyCooldowns(row: MatchRow, now: Date) {
    const absentees =
      row.format === "MTG_COMMANDER"
        ? row.seats.filter((s) => !s.ready).map((s) => s.user.id)
        : [!row.player1Ready && row.player1Id, !row.player2Ready && row.player2Id].filter((id): id is string => Boolean(id));

    for (const userId of absentees) {
      const fails = await prisma.match.count({
        where: {
          cancelReason: "READY_TIMEOUT",
          createdAt: { gte: new Date(now.getTime() - READY_FAILS_WINDOW_MS) },
          OR: [
            { format: { not: "MTG_COMMANDER" }, player1Id: userId, player1Ready: false },
            { format: { not: "MTG_COMMANDER" }, player2Id: userId, player2Ready: false },
            { format: "MTG_COMMANDER", seats: { some: { userId, ready: false } } },
          ],
        },
      });
      if (fails >= READY_FAILS_LIMIT) {
        await prisma.user.update({
          where: { id: userId },
          data: { queueBanUntil: new Date(now.getTime() + QUEUE_COOLDOWN_MS) },
        });
      }
    }
  }

  /** Matchs dont une échéance est dépassée (ex. après un redémarrage avec Redis vidé). */
  async findOverdue(now = new Date()) {
    const rows = await prisma.match.findMany({
      where: {
        OR: [
          { status: "READY_CHECK", readyDeadline: { lte: now } },
          { status: "IN_PROGRESS", endsAt: { lte: now } },
          { status: { in: ["RESULT_ENTRY", "AWAITING_CONFIRMATION"] }, phaseDeadline: { lte: now } },
        ],
      },
      select: { id: true, status: true },
    });
    const kindByStatus: Partial<Record<string, TimerKind>> = {
      READY_CHECK: "READY_TIMEOUT",
      IN_PROGRESS: "TIME_UP",
      RESULT_ENTRY: "RESULT_TIMEOUT",
      AWAITING_CONFIRMATION: "CONFIRMATION_TIMEOUT",
    };
    return rows.map((row) => ({ matchId: row.id, kind: kindByStatus[row.status]! }));
  }
}

/** Met à jour les cotes du format du match (Glicko-2) et enregistre les variations. */
async function applyRatings(tx: Prisma.TransactionClient, row: MatchRow, outcome: MatchOutcome, now: Date) {
  const format = row.format;
  // Requêtes séquentielles : une transaction n'a qu'une connexion (pas de requêtes parallèles dessus).
  const p1 = { id: row.player1Id, ...(await ratingIn(tx, row.player1Id, format)) };
  const p2 = { id: row.player2Id, ...(await ratingIn(tx, row.player2Id, format)) };
  const before = [p1, p2].map((p) =>
    inflateForInactivity({ rating: p.rating, deviation: p.ratingDeviation, volatility: p.volatility }, p.lastMatchAt, now),
  );
  const after = rateMatch(before[0], before[1], outcome === "P1_WIN" ? "A_WIN" : outcome === "P2_WIN" ? "B_WIN" : "DOUBLE_LOSS");
  const won = [outcome === "P1_WIN", outcome === "P2_WIN"];

  for (const [i, player] of [p1, p2].entries()) {
    const updated = {
      rating: after[i].rating,
      ratingDeviation: after[i].deviation,
      volatility: after[i].volatility,
      lastMatchAt: now,
    };
    await tx.playerRating.upsert({
      where: { userId_format: { userId: player.id, format } },
      create: { userId: player.id, format, ...updated, matchesPlayed: 1, wins: won[i] ? 1 : 0, losses: won[i] ? 0 : 1 },
      update: { ...updated, matchesPlayed: { increment: 1 }, wins: { increment: won[i] ? 1 : 0 }, losses: { increment: won[i] ? 0 : 1 } },
    });
    await tx.ratingChange.create({
      data: {
        matchId: row.id,
        userId: player.id,
        ratingBefore: player.rating,
        ratingAfter: after[i].rating,
        devBefore: player.ratingDeviation,
        devAfter: after[i].deviation,
      },
    });
  }
}

function actionPayload(action: MatchAction): Prisma.InputJsonValue | undefined {
  if (action.type === "DECLARE") {
    return { claim: action.claim, score: action.claim === "WIN" ? action.score : null, diceWinnerId: action.diceWinnerId };
  }
  if (action.type === "ADMIN_RESOLVE") return { resolution: action.resolution };
  return undefined;
}

function commanderPayload(action: CommanderAction): Prisma.InputJsonValue | undefined {
  if (action.type === "DECLARE" || action.type === "LAST_STANDING" || action.type === "JUDGE_DECISION") return { winnerId: action.winnerId };
  if (action.type === "ADMIN_RESOLVE") return { resolution: action.resolution };
  return undefined;
}

function readLive(value: unknown): LiveState {
  return (value as LiveState | null) ?? initialLiveState();
}

function toState(row: MatchRow): MatchState {
  return {
    status: row.status,
    player1Id: row.player1Id,
    player2Id: row.player2Id,
    player1Ready: row.player1Ready,
    player2Ready: row.player2Ready,
    timeExpired: row.timeExpired,
    conceded: row.conceded,
    readyDeadline: row.readyDeadline,
    startedAt: row.startedAt,
    endsAt: row.endsAt,
    phaseDeadline: row.phaseDeadline,
    finishedAt: row.finishedAt,
    outcome: row.outcome,
    cancelReason: row.cancelReason,
    declaredById: row.declaredById,
    declaredOutcome: row.declaredOutcome,
    score: row.score as Score | null,
    diceWinnerId: row.diceWinnerId,
  };
}

function toPublic(row: MatchRow, matchDurationMs: number): AnyMatch {
  if (row.format === "MTG_COMMANDER") return toCommanderPublic(row);
  const player = (user: MatchRow["player1"], ready: boolean) => publicPlayer(user, ready, row.format);
  return {
    game: row.game,
    format: row.format,
    id: row.id,
    status: row.status,
    ranked: row.ranked,
    players: [player(row.player1, row.player1Ready), player(row.player2, row.player2Ready)],
    readyDeadline: row.readyDeadline.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    phaseDeadline: row.phaseDeadline?.toISOString() ?? null,
    timeExpired: row.timeExpired,
    conceded: row.conceded,
    declaration:
      row.declaredById && row.declaredOutcome
        ? {
            byId: row.declaredById,
            outcome: row.declaredOutcome,
            score: row.score as Score | null,
            diceWinnerId: row.diceWinnerId,
          }
        : null,
    outcome: row.outcome,
    cancelReason: row.cancelReason,
    ratingChanges: row.ratingChanges.map((c) => ({
      userId: c.userId,
      before: Math.round(c.ratingBefore),
      after: Math.round(c.ratingAfter),
    })),
    live: readLive(row.live),
    judgeCall: publicJudgeCall(row),
    extensionMs:
      row.startedAt && row.endsAt ? Math.max(0, row.endsAt.getTime() - row.startedAt.getTime() - matchDurationMs) : 0,
    serverNow: new Date().toISOString(),
  };
}
