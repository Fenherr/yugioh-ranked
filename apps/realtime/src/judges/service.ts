import { prisma } from "@ygo/db";
import { type ActionError, CHAT_MAX_LENGTH, canJudge, type ChatMessage, isFinal, type JudgeCallSummary, type UserRole } from "@ygo/shared";

type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: ActionError };

export type JudgeServiceDeps = {
  /** Diffuse un message du chat aux personnes présentes dans la salle du match. */
  sendChat: (message: ChatMessage) => void | Promise<void>;
  /** Rediffuse l'état du match (l'appel en cours en fait partie). */
  refreshMatch: (matchId: string) => Promise<void>;
  /** Envoie la liste des appels aux judges connectés. */
  publishCalls: (calls: JudgeCallSummary[]) => void | Promise<void>;
};

const CHAT_HISTORY_LIMIT = 200;
/** Anti-flood : au plus 5 messages par tranche de 5 secondes et par personne. */
const FLOOD_WINDOW_MS = 5_000;
const FLOOD_MAX = 5;

const nameOf = (u: { username: string | null; displayUsername: string | null } | null) =>
  u ? (u.displayUsername ?? u.username ?? "?") : "?";

/**
 * Appels aux judges et chat des matchs. Un judge (ou un admin) peut observer n'importe quel match ;
 * ses pouvoirs sur un match exigent qu'il ait pris en charge l'appel en cours (sauf admin).
 */
export class JudgeService {
  private readonly recentMessages = new Map<string, number[]>();

  constructor(private readonly deps: JudgeServiceDeps) {}

  async roleOf(userId: string): Promise<UserRole> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    // Un modérateur arbitre comme un judge (il doit prendre l'appel pour agir sur un match).
    return user?.role === "admin" ? "admin" : canJudge(user?.role) ? "judge" : "user";
  }

  async isJudge(userId: string) {
    return (await this.roleOf(userId)) !== "user";
  }

  /** Le judge a-t-il la main sur ce match ? (admin : toujours ; judge : s'il a pris l'appel en cours) */
  async canAct(userId: string, matchId: string) {
    const role = await this.roleOf(userId);
    if (role === "admin") return true;
    if (role !== "judge") return false;
    const call = await prisma.judgeCall.findFirst({ where: { matchId, status: "TAKEN", judgeId: userId } });
    return call !== null;
  }

  /** Rôle d'une personne dans la salle d'un match : joueur, judge (spectateur) ou aucun accès. */
  async accessTo(userId: string, matchId: string): Promise<"player" | "judge" | null> {
    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { seats: { select: { userId: true } } } });
    if (!match) return null;
    if (match.seats.some((s) => s.userId === userId)) return "player";
    return (await this.isJudge(userId)) ? "judge" : null;
  }

  // ─── Appels ─────────────────────────────────────────────────────────

  async call(matchId: string, userId: string): Promise<Result> {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: {
        status: true,
        seats: { select: { userId: true } },
        judgeCalls: { where: { status: { not: "CLOSED" } }, select: { id: true } },
      },
    });
    if (!match) return { ok: false, error: "NOT_FOUND" };
    if (!match.seats.some((s) => s.userId === userId)) return { ok: false, error: "NOT_A_PLAYER" };
    if (isFinal(match.status)) return { ok: false, error: "WRONG_STATUS" };
    if (match.judgeCalls.length > 0) return { ok: false, error: "CALL_ALREADY_OPEN" };

    const caller = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { username: true, displayUsername: true } });
    await prisma.$transaction([
      prisma.judgeCall.create({ data: { matchId, openedById: userId } }),
      prisma.matchEvent.create({ data: { matchId, userId, type: "JUDGE_CALL" } }),
    ]);
    await this.system(matchId, `${nameOf(caller)} appelle un judge.`);
    await this.deps.refreshMatch(matchId);
    await this.publish();
    return { ok: true, data: undefined };
  }

  async take(callId: string, judgeId: string): Promise<Result<{ matchId: string }>> {
    if (!(await this.isJudge(judgeId))) return { ok: false, error: "FORBIDDEN" };
    // Prise en charge atomique : un seul judge par appel.
    const { count } = await prisma.judgeCall.updateMany({
      where: { id: callId, OR: [{ status: "OPEN" }, { status: "TAKEN", judgeId }] },
      data: { status: "TAKEN", judgeId, takenAt: new Date() },
    });
    const call = await prisma.judgeCall.findUnique({
      where: { id: callId },
      select: { matchId: true, judgeId: true, judge: { select: { username: true, displayUsername: true } } },
    });
    if (!call) return { ok: false, error: "NOT_FOUND" };
    if (count === 0 || call.judgeId !== judgeId) return { ok: false, error: "CALL_ALREADY_OPEN" };

    await prisma.matchEvent.create({ data: { matchId: call.matchId, userId: judgeId, type: "JUDGE_TAKE" } });
    await this.system(call.matchId, `Le judge ${nameOf(call.judge)} a rejoint la discussion.`);
    await this.deps.refreshMatch(call.matchId);
    await this.publish();
    return { ok: true, data: { matchId: call.matchId } };
  }

  async close(callId: string, judgeId: string): Promise<Result> {
    const call = await prisma.judgeCall.findUnique({ where: { id: callId }, select: { matchId: true, judgeId: true, status: true } });
    if (!call || call.status === "CLOSED") return { ok: false, error: "NOT_FOUND" };
    const role = await this.roleOf(judgeId);
    if (role !== "admin" && call.judgeId !== judgeId) return { ok: false, error: "FORBIDDEN" };

    await prisma.judgeCall.update({ where: { id: callId }, data: { status: "CLOSED", closedAt: new Date() } });
    await prisma.matchEvent.create({ data: { matchId: call.matchId, userId: judgeId, type: "JUDGE_CLOSE" } });
    await this.system(call.matchId, "Le judge a clôturé l'appel. Le chat reste ouvert.");
    await this.deps.refreshMatch(call.matchId);
    await this.publish();
    return { ok: true, data: undefined };
  }

  /** Fin du match : les appels encore ouverts sont clôturés automatiquement. */
  async closeForMatch(matchId: string) {
    const { count } = await prisma.judgeCall.updateMany({
      where: { matchId, status: { not: "CLOSED" } },
      data: { status: "CLOSED", closedAt: new Date() },
    });
    if (count > 0) {
      await this.system(matchId, "Match terminé : l'appel au judge est clôturé.");
      // L'état diffusé à la fin du match contenait encore l'appel : on le rediffuse, appel clos.
      await this.deps.refreshMatch(matchId);
      await this.publish();
    }
  }

  async openCalls(): Promise<JudgeCallSummary[]> {
    const player = { select: { username: true, displayUsername: true } } as const;
    const calls = await prisma.judgeCall.findMany({
      where: { status: { in: ["OPEN", "TAKEN"] } },
      orderBy: { createdAt: "asc" },
      include: {
        openedBy: player,
        judge: { select: { id: true, username: true, displayUsername: true } },
        match: { select: { game: true, format: true, seats: { orderBy: { seat: "asc" }, select: { user: player } } } },
      },
    });
    return calls.map((c) => ({
      id: c.id,
      matchId: c.matchId,
      status: c.status as "OPEN" | "TAKEN",
      createdAt: c.createdAt.toISOString(),
      openedBy: nameOf(c.openedBy),
      game: c.match.game,
      format: c.match.format,
      players: c.match.seats.map((s) => nameOf(s.user)),
      judge: c.judge ? { id: c.judge.id, name: nameOf(c.judge) } : null,
    }));
  }

  async publish() {
    await this.deps.publishCalls(await this.openCalls());
  }

  // ─── Chat ───────────────────────────────────────────────────────────

  async history(matchId: string, userId: string): Promise<Result<ChatMessage[]>> {
    if (!(await this.accessTo(userId, matchId))) return { ok: false, error: "NOT_FOUND" };
    const match = await prisma.match.findUniqueOrThrow({ where: { id: matchId }, select: { seats: { select: { userId: true } } } });
    const messages = await prisma.chatMessage.findMany({
      where: { matchId },
      orderBy: { createdAt: "desc" },
      take: CHAT_HISTORY_LIMIT,
      include: { author: { select: { id: true, username: true, displayUsername: true } } },
    });
    const players = new Set(match.seats.map((seat) => seat.userId));
    return { ok: true, data: messages.reverse().map((m) => toDto(m, players)) };
  }

  async send(matchId: string, userId: string, rawBody: unknown): Promise<Result> {
    const body = typeof rawBody === "string" ? rawBody.trim() : "";
    if (!body || body.length > CHAT_MAX_LENGTH) return { ok: false, error: "MESSAGE_INVALID" };
    const access = await this.accessTo(userId, matchId);
    if (!access) return { ok: false, error: "NOT_FOUND" };
    if (this.isFlooding(userId)) return { ok: false, error: "CONFLICT" };

    const message = await prisma.chatMessage.create({
      data: { matchId, authorId: userId, body },
      include: { author: { select: { id: true, username: true, displayUsername: true } } },
    });
    const match = await prisma.match.findUniqueOrThrow({ where: { id: matchId }, select: { seats: { select: { userId: true } } } });
    await this.deps.sendChat(toDto(message, new Set(match.seats.map((seat) => seat.userId))));
    return { ok: true, data: undefined };
  }

  /** Message système (appel, décision d'un judge…) visible de tous dans le chat. */
  async system(matchId: string, body: string) {
    const message = await prisma.chatMessage.create({ data: { matchId, body } });
    await this.deps.sendChat(toDto({ ...message, author: null }, new Set()));
  }

  private isFlooding(userId: string) {
    const now = Date.now();
    const recent = (this.recentMessages.get(userId) ?? []).filter((t) => now - t < FLOOD_WINDOW_MS);
    if (recent.length >= FLOOD_MAX) return true;
    recent.push(now);
    this.recentMessages.set(userId, recent);
    return false;
  }
}

type MessageRow = {
  id: string;
  matchId: string;
  body: string;
  createdAt: Date;
  author: { id: string; username: string | null; displayUsername: string | null } | null;
};

function toDto(message: MessageRow, players: Set<string>): ChatMessage {
  return {
    id: message.id,
    matchId: message.matchId,
    body: message.body,
    createdAt: message.createdAt.toISOString(),
    author: message.author
      ? { id: message.author.id, name: nameOf(message.author), role: players.has(message.author.id) ? "player" : "judge" }
      : null,
  };
}
