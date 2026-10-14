import { prisma } from "@ygo/db";
import { type ActionError, findPairs, type QueueEntry, type QueueStatus, ratingWindow } from "@ygo/shared";
import type { Redis } from "ioredis";

// Retire deux joueurs de la file uniquement s'ils y sont encore tous les deux (atomique).
const TAKE_PAIR = `
if redis.call('ZSCORE', KEYS[1], ARGV[1]) and redis.call('ZSCORE', KEYS[1], ARGV[2]) then
  redis.call('ZREM', KEYS[1], ARGV[1], ARGV[2])
  redis.call('HDEL', KEYS[2], ARGV[1], ARGV[2])
  return 1
end
return 0`;

const LAST_OPPONENT_TTL_S = 60 * 60;

export type JoinResult = { ok: true; status: QueueStatus } | { ok: false; error: ActionError; until?: string };

/**
 * File d'attente du matchmaking dans Redis :
 * - `queue` (sorted set) : userId → cote
 * - `joined` (hash) : userId → horodatage d'entrée
 * - `last:<userId>` : dernier adversaire (pour éviter les rematchs immédiats)
 */
export class MatchmakingQueue {
  private readonly keys;

  constructor(
    private readonly redis: Redis,
    prefix: string,
  ) {
    this.keys = {
      queue: `${prefix}:mm:queue`,
      joined: `${prefix}:mm:joined`,
      lock: `${prefix}:mm:lock`,
      last: (userId: string) => `${prefix}:mm:last:${userId}`,
    };
  }

  async join(userId: string, activeMatchId: string | null): Promise<JoinResult> {
    if (activeMatchId) return { ok: false, error: "IN_MATCH" };

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, emailVerified: true, banned: true, banExpires: true, rating: true, queueBanUntil: true },
    });
    const suspended = user?.banned && (!user.banExpires || user.banExpires > new Date());
    if (!user || suspended) return { ok: false, error: "UNAUTHORIZED" };
    if (!user.username || !user.emailVerified) return { ok: false, error: "PROFILE_INCOMPLETE" };
    if (user.queueBanUntil && user.queueBanUntil > new Date()) {
      return { ok: false, error: "QUEUE_COOLDOWN", until: user.queueBanUntil.toISOString() };
    }

    await this.redis
      .multi()
      .zadd(this.keys.queue, "NX", user.rating, userId)
      .hsetnx(this.keys.joined, userId, Date.now())
      .exec();
    return { ok: true, status: await this.status(userId) };
  }

  async leave(userId: string): Promise<QueueStatus> {
    await this.redis.multi().zrem(this.keys.queue, userId).hdel(this.keys.joined, userId).exec();
    return { inQueue: false };
  }

  async status(userId: string): Promise<QueueStatus> {
    const joinedAt = await this.redis.hget(this.keys.joined, userId);
    if (!joinedAt) return { inQueue: false };
    const since = Number(joinedAt);
    return { inQueue: true, since: new Date(since).toISOString(), window: ratingWindow(Date.now() - since) };
  }

  /**
   * Un tick de matchmaking : calcule les paires et retire atomiquement chaque paire de la file.
   * Un verrou Redis garantit qu'un seul process apparie à la fois.
   */
  async takePairs(lockMs: number): Promise<[string, string][]> {
    const locked = await this.redis.set(this.keys.lock, "1", "PX", lockMs, "NX");
    if (!locked) return [];
    try {
      const [ratings, joined] = await Promise.all([
        this.redis.zrange(this.keys.queue, 0, -1, "WITHSCORES"),
        this.redis.hgetall(this.keys.joined),
      ]);
      const entries: QueueEntry[] = [];
      for (let i = 0; i < ratings.length; i += 2) {
        const userId = ratings[i];
        entries.push({ userId, rating: Number(ratings[i + 1]), joinedAt: Number(joined[userId] ?? Date.now()) });
      }
      if (entries.length < 2) return [];

      const lastOpponents = await this.redis.mget(entries.map((e) => this.keys.last(e.userId)));
      entries.forEach((entry, i) => (entry.lastOpponentId = lastOpponents[i]));

      const taken: [string, string][] = [];
      for (const [a, b] of findPairs(entries, Date.now())) {
        const ok = await this.redis.eval(TAKE_PAIR, 2, this.keys.queue, this.keys.joined, a.userId, b.userId);
        if (ok === 1) taken.push([a.userId, b.userId]);
      }
      return taken;
    } finally {
      await this.redis.del(this.keys.lock);
    }
  }

  async rememberOpponents(a: string, b: string) {
    await this.redis
      .multi()
      .set(this.keys.last(a), b, "EX", LAST_OPPONENT_TTL_S)
      .set(this.keys.last(b), a, "EX", LAST_OPPONENT_TTL_S)
      .exec();
  }

  /** Remet un joueur en file (si la création du match a échoué). */
  async requeue(userId: string, joinedAt: number) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { rating: true } });
    if (!user) return;
    await this.redis.multi().zadd(this.keys.queue, user.rating, userId).hset(this.keys.joined, userId, joinedAt).exec();
  }

  /** Vide la file (tests). */
  async clear() {
    const lastKeys = await this.redis.keys(this.keys.last("*"));
    await this.redis.del(this.keys.queue, this.keys.joined, this.keys.lock, ...lastKeys);
  }
}
