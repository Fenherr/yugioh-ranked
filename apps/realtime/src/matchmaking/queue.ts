import { prisma } from "@ygo/db";
import { type ActionError, findPairs, QUEUE_MODES, type QueueEntry, type QueueMode, type QueueStatus, ratingWindow } from "@ygo/shared";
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
 * Files d'attente du matchmaking dans Redis, une par mode (classé / non classé) :
 * - `<mode>:queue` (sorted set) : userId → cote
 * - `<mode>:joined` (hash) : userId → horodatage d'entrée
 * - `last:<userId>` : dernier adversaire (pour éviter les rematchs immédiats)
 * Un joueur n'est jamais dans les deux files à la fois.
 */
export class MatchmakingQueue {
  private readonly keys;

  constructor(
    private readonly redis: Redis,
    prefix: string,
  ) {
    this.keys = {
      // Le mode classé garde les clés d'origine (files en cours conservées lors d'une mise à jour).
      queue: (mode: QueueMode) => (mode === "RANKED" ? `${prefix}:mm:queue` : `${prefix}:mm:unranked:queue`),
      joined: (mode: QueueMode) => (mode === "RANKED" ? `${prefix}:mm:joined` : `${prefix}:mm:unranked:joined`),
      lock: `${prefix}:mm:lock`,
      last: (userId: string) => `${prefix}:mm:last:${userId}`,
    };
  }

  async join(userId: string, activeMatchId: string | null, mode: QueueMode = "RANKED"): Promise<JoinResult> {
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

    const other: QueueMode = mode === "RANKED" ? "UNRANKED" : "RANKED";
    await this.redis
      .multi()
      .zrem(this.keys.queue(other), userId)
      .hdel(this.keys.joined(other), userId)
      .zadd(this.keys.queue(mode), "NX", user.rating, userId)
      .hsetnx(this.keys.joined(mode), userId, Date.now())
      .exec();
    return { ok: true, status: await this.status(userId) };
  }

  async leave(userId: string): Promise<QueueStatus> {
    const multi = this.redis.multi();
    for (const mode of QUEUE_MODES) multi.zrem(this.keys.queue(mode), userId).hdel(this.keys.joined(mode), userId);
    await multi.exec();
    return { inQueue: false };
  }

  async status(userId: string): Promise<QueueStatus> {
    for (const mode of QUEUE_MODES) {
      const joinedAt = await this.redis.hget(this.keys.joined(mode), userId);
      if (!joinedAt) continue;
      const since = Number(joinedAt);
      return { inQueue: true, mode, since: new Date(since).toISOString(), window: ratingWindow(Date.now() - since) };
    }
    return { inQueue: false };
  }

  /**
   * Un tick de matchmaking : calcule les paires et retire atomiquement chaque paire de la file.
   * Un verrou Redis garantit qu'un seul process apparie à la fois.
   */
  async takePairs(lockMs: number): Promise<[string, string, QueueMode][]> {
    const locked = await this.redis.set(this.keys.lock, "1", "PX", lockMs, "NX");
    if (!locked) return [];
    try {
      const taken: [string, string, QueueMode][] = [];
      for (const mode of QUEUE_MODES) {
        for (const [a, b] of await this.pairsFor(mode)) taken.push([a, b, mode]);
      }
      return taken;
    } finally {
      await this.redis.del(this.keys.lock);
    }
  }

  private async pairsFor(mode: QueueMode): Promise<[string, string][]> {
    {
      const [ratings, joined] = await Promise.all([
        this.redis.zrange(this.keys.queue(mode), 0, -1, "WITHSCORES"),
        this.redis.hgetall(this.keys.joined(mode)),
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
        const ok = await this.redis.eval(TAKE_PAIR, 2, this.keys.queue(mode), this.keys.joined(mode), a.userId, b.userId);
        if (ok === 1) taken.push([a.userId, b.userId]);
      }
      return taken;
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
  async requeue(userId: string, joinedAt: number, mode: QueueMode = "RANKED") {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { rating: true } });
    if (!user) return;
    await this.redis
      .multi()
      .zadd(this.keys.queue(mode), user.rating, userId)
      .hset(this.keys.joined(mode), userId, joinedAt)
      .exec();
  }

  /** Vide la file (tests). */
  async clear() {
    const lastKeys = await this.redis.keys(this.keys.last("*"));
    const queues = QUEUE_MODES.flatMap((mode) => [this.keys.queue(mode), this.keys.joined(mode)]);
    await this.redis.del(...queues, this.keys.lock, ...lastKeys);
  }
}
