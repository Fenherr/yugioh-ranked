import { type Prisma, prisma } from "@ygo/db";
import {
  type ActionError,
  applyLive,
  inflateForInactivity,
  initialLiveState,
  type LiveAction,
  type LiveCommand,
  type LiveState,
  isFinal,
  type MatchAction,
  type MatchOutcome,
  type MatchState,
  type PublicMatch,
  QUEUE_COOLDOWN_MS,
  rateMatch,
  READY_FAILS_LIMIT,
  READY_FAILS_WINDOW_MS,
  type Score,
  type TimerKind,
  type Timings,
  transition,
} from "@ygo/shared";

const MAX_ATTEMPTS = 5;

export type ActionResult = { ok: true; match: PublicMatch } | { ok: false; error: ActionError };

export type MatchServiceDeps = {
  timings: Timings;
  scheduleTimer: (matchId: string, kind: TimerKind, at: Date) => Promise<void>;
  /** Diffuse le nouvel état aux joueurs présents dans la salle. */
  broadcast: (match: PublicMatch) => void;
  /** Prévient un joueur qu'il n'a plus (ou a de nouveau) un match actif. */
  notifyActiveMatch: (userId: string, matchId: string | null) => void;
};

const matchInclude = {
  player1: { select: { id: true, username: true, displayUsername: true, image: true, rating: true } },
  player2: { select: { id: true, username: true, displayUsername: true, image: true, rating: true } },
  ratingChanges: { select: { userId: true, ratingBefore: true, ratingAfter: true } },
  judgeCalls: {
    where: { status: { in: ["OPEN", "TAKEN"] } },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { id: true, status: true, judgeId: true, judge: { select: { username: true, displayUsername: true } } },
  },
} satisfies Prisma.MatchInclude;

type MatchRow = Prisma.MatchGetPayload<{ include: typeof matchInclude }>;

const ACTIVE_STATUSES = ["READY_CHECK", "IN_PROGRESS", "RESULT_ENTRY", "AWAITING_CONFIRMATION", "DISPUTED"] as const;

export class MatchService {
  constructor(private readonly deps: MatchServiceDeps) {}

  /** Crée un match entre deux joueurs et lance le ready check de 2 min. */
  async create(player1Id: string, player2Id: string, ranked = true): Promise<PublicMatch> {
    const readyDeadline = new Date(Date.now() + this.deps.timings.readyCheck);
    const row = await prisma.match.create({
      data: {
        player1Id,
        player2Id,
        ranked,
        readyDeadline,
        events: { create: { type: "CREATED" } },
      },
      include: matchInclude,
    });
    await this.deps.scheduleTimer(row.id, "READY_TIMEOUT", readyDeadline);
    return toPublic(row, this.deps.timings.match);
  }

  async get(matchId: string): Promise<PublicMatch | null> {
    const row = await prisma.match.findUnique({ where: { id: matchId }, include: matchInclude });
    return row ? toPublic(row, this.deps.timings.match) : null;
  }

  async isPlayer(matchId: string, userId: string) {
    const count = await prisma.match.count({
      where: { id: matchId, OR: [{ player1Id: userId }, { player2Id: userId }] },
    });
    return count > 0;
  }

  async findActiveMatchId(userId: string): Promise<string | null> {
    const match = await prisma.match.findFirst({
      where: { status: { in: [...ACTIVE_STATUSES] }, OR: [{ player1Id: userId }, { player2Id: userId }] },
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
        select: { status: true, player1Id: true, player2Id: true, live: true, liveVersion: true },
      });
      if (!row) return { ok: false, error: "NOT_FOUND" };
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
    const absentees = [
      !row.player1Ready && row.player1Id,
      !row.player2Ready && row.player2Id,
    ].filter((id): id is string => Boolean(id));

    for (const userId of absentees) {
      const fails = await prisma.match.count({
        where: {
          cancelReason: "READY_TIMEOUT",
          createdAt: { gte: new Date(now.getTime() - READY_FAILS_WINDOW_MS) },
          OR: [
            { player1Id: userId, player1Ready: false },
            { player2Id: userId, player2Ready: false },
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

async function applyRatings(tx: Prisma.TransactionClient, row: MatchRow, outcome: MatchOutcome, now: Date) {
  const select = { id: true, rating: true, ratingDeviation: true, volatility: true, lastMatchAt: true } as const;
  // Requêtes séquentielles : une transaction n'a qu'une connexion (pas de requêtes parallèles dessus).
  const p1 = await tx.user.findUniqueOrThrow({ where: { id: row.player1Id }, select });
  const p2 = await tx.user.findUniqueOrThrow({ where: { id: row.player2Id }, select });
  const before = [p1, p2].map((p) =>
    inflateForInactivity({ rating: p.rating, deviation: p.ratingDeviation, volatility: p.volatility }, p.lastMatchAt, now),
  );
  const after = rateMatch(before[0], before[1], outcome === "P1_WIN" ? "A_WIN" : outcome === "P2_WIN" ? "B_WIN" : "DOUBLE_LOSS");
  const won = [outcome === "P1_WIN", outcome === "P2_WIN"];

  for (const [i, player] of [p1, p2].entries()) {
    await tx.user.update({
      where: { id: player.id },
      data: {
        rating: after[i].rating,
        ratingDeviation: after[i].deviation,
        volatility: after[i].volatility,
        matchesPlayed: { increment: 1 },
        wins: { increment: won[i] ? 1 : 0 },
        losses: { increment: won[i] ? 0 : 1 },
        lastMatchAt: now,
      },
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

function toPublic(row: MatchRow, matchDurationMs: number): PublicMatch {
  const call = row.judgeCalls[0];
  const player = (p: MatchRow["player1"], ready: boolean) => ({
    id: p.id,
    username: p.displayUsername ?? p.username ?? "?",
    image: p.image,
    rating: Math.round(p.rating),
    ready,
  });
  return {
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
    judgeCall: call
      ? {
          id: call.id,
          status: call.status as "OPEN" | "TAKEN",
          judgeId: call.judgeId,
          judgeName: call.judge ? (call.judge.displayUsername ?? call.judge.username) : null,
        }
      : null,
    extensionMs:
      row.startedAt && row.endsAt ? Math.max(0, row.endsAt.getTime() - row.startedAt.getTime() - matchDurationMs) : 0,
    serverNow: new Date().toISOString(),
  };
}
