import { prisma } from "@ygo/db";
import {
  type ActionError,
  CHAT_MAX_LENGTH,
  SPECTATOR_CHAT_HISTORY,
  SPECTATOR_CHAT_TTL_MS,
  type SpectatorChatMessage,
} from "@ygo/shared";
import type { Redis } from "ioredis";
import { randomUUID } from "node:crypto";

const FLOOD_WINDOW_MS = 5_000;
const FLOOD_MAX = 5;

type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: ActionError };

/**
 * Chat des spectateurs d'un match : éphémère (liste Redis des derniers messages, expirée au bout d'un jour),
 * jamais montré aux joueurs pour qu'aucun conseil ne leur parvienne pendant le duel.
 * Le contrôle d'accès (rôle « spectateur » dans la salle) est fait par l'appelant.
 */
export class SpectatorChat {
  private readonly recentMessages = new Map<string, number[]>();

  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
  ) {}

  private key(matchId: string) {
    return `${this.prefix}:spectator-chat:${matchId}`;
  }

  async history(matchId: string): Promise<SpectatorChatMessage[]> {
    const raw = await this.redis.lrange(this.key(matchId), 0, -1);
    return raw.map((entry) => JSON.parse(entry) as SpectatorChatMessage);
  }

  async add(matchId: string, userId: string, rawBody: unknown): Promise<Result<SpectatorChatMessage>> {
    const body = typeof rawBody === "string" ? rawBody.trim() : "";
    if (!body || body.length > CHAT_MAX_LENGTH) return { ok: false, error: "MESSAGE_INVALID" };
    if (this.isFlooding(userId)) return { ok: false, error: "CONFLICT" };
    const author = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { username: true, displayUsername: true } });
    const message: SpectatorChatMessage = {
      id: randomUUID(),
      matchId,
      author: { id: userId, name: author.displayUsername ?? author.username ?? "?" },
      body,
      createdAt: new Date().toISOString(),
    };
    await this.redis
      .multi()
      .rpush(this.key(matchId), JSON.stringify(message))
      .ltrim(this.key(matchId), -SPECTATOR_CHAT_HISTORY, -1)
      .pexpire(this.key(matchId), SPECTATOR_CHAT_TTL_MS)
      .exec();
    return { ok: true, data: message };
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
