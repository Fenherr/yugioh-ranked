import { prisma } from "@ygo/db";
import {
  type ActionError,
  commanderQueueSize,
  findPairs,
  parseQueueMode,
  QUEUE_MODES,
  type QueueEntry,
  type QueueMode,
  type QueueStatus,
  ratingWindow,
} from "@ygo/shared";
import type { Redis } from "ioredis";
import { ratingIn } from "../matches/ratings.ts";

// Retire deux joueurs de la file uniquement s'ils y sont encore tous les deux (atomique).
const TAKE_PAIR = `
if redis.call('ZSCORE', KEYS[1], ARGV[1]) and redis.call('ZSCORE', KEYS[1], ARGV[2]) then
  redis.call('ZREM', KEYS[1], ARGV[1], ARGV[2])
  redis.call('HDEL', KEYS[2], ARGV[1], ARGV[2])
  return 1
end
return 0`;

// Retire un groupe de joueurs (Commander) uniquement s'ils y sont encore tous (atomique).
const TAKE_GROUP = `
for i = 1, #ARGV do
  if not redis.call('ZSCORE', KEYS[1], ARGV[i]) then return 0 end
end
for i = 1, #ARGV do
  redis.call('ZREM', KEYS[1], ARGV[i])
  redis.call('HDEL', KEYS[2], ARGV[i])
end
return 1`;

const LAST_OPPONENT_TTL_S = 60 * 60;

/** File par défaut : Yu-Gi-Oh! Standard classé. */
export const DEFAULT_MODE: QueueMode = "YGO_STANDARD:RANKED";
const slug = (mode: QueueMode) => mode.toLowerCase().replace(":", "-");

export type JoinResult = { ok: true; status: QueueStatus } | { ok: false; error: ActionError; until?: string };

/** Joueurs à réunir dans un même match, et la file dont ils viennent. */
export type QueueMatch = { players: string[]; mode: QueueMode };

/**
 * Files d'attente du matchmaking dans Redis, une par mode (Yu-Gi-Oh! classé / non classé, Commander à 2, 3, 4) :
 * - `<mode>:queue` (sorted set) : userId → cote (Yu-Gi-Oh!) ou heure d'arrivée (Commander, premier arrivé premier servi)
 * - `<mode>:joined` (hash) : userId → horodatage d'entrée
 * - `last:<userId>` : dernier adversaire (pour éviter les rematchs immédiats en Yu-Gi-Oh!)
 * Un joueur n'est jamais dans deux files à la fois.
 */
export class MatchmakingQueue {
  private readonly keys;

  constructor(
    private readonly redis: Redis,
    prefix: string,
  ) {
    this.keys = {
      // La file classée de Yu-Gi-Oh! Standard garde ses clés d'origine (file en cours conservée lors d'une mise à jour).
      queue: (mode: QueueMode) => (mode === DEFAULT_MODE ? `${prefix}:mm:queue` : `${prefix}:mm:${slug(mode)}:queue`),
      joined: (mode: QueueMode) => (mode === DEFAULT_MODE ? `${prefix}:mm:joined` : `${prefix}:mm:${slug(mode)}:joined`),
      lock: `${prefix}:mm:lock`,
      last: (userId: string) => `${prefix}:mm:last:${userId}`,
    };
  }

  async join(userId: string, activeMatchId: string | null, mode: QueueMode = DEFAULT_MODE): Promise<JoinResult> {
    if (activeMatchId) return { ok: false, error: "IN_MATCH" };

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, emailVerified: true, banned: true, banExpires: true, queueBanUntil: true },
    });
    const suspended = user?.banned && (!user.banExpires || user.banExpires > new Date());
    if (!user || suspended) return { ok: false, error: "UNAUTHORIZED" };
    if (!user.username || !user.emailVerified) return { ok: false, error: "PROFILE_INCOMPLETE" };
    if (user.queueBanUntil && user.queueBanUntil > new Date()) {
      return { ok: false, error: "QUEUE_COOLDOWN", until: user.queueBanUntil.toISOString() };
    }

    // Appariement par la cote du format de la file.
    const { rating } = await ratingIn(prisma, userId, parseQueueMode(mode).format);
    const multi = this.redis.multi();
    for (const other of QUEUE_MODES) if (other !== mode) multi.zrem(this.keys.queue(other), userId).hdel(this.keys.joined(other), userId);
    const now = Date.now();
    await multi
      .zadd(this.keys.queue(mode), "NX", commanderQueueSize(mode) ? now : rating, userId)
      .hsetnx(this.keys.joined(mode), userId, now)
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
      const window = commanderQueueSize(mode) ? 0 : ratingWindow(Date.now() - since);
      const waiting = await this.redis.zcard(this.keys.queue(mode));
      return { inQueue: true, mode, since: new Date(since).toISOString(), window, waiting };
    }
    return { inQueue: false };
  }

  /** Joueurs présents dans une file (pour leur envoyer le nombre de joueurs en attente). */
  async members(mode: QueueMode) {
    return this.redis.zrange(this.keys.queue(mode), 0, -1);
  }

  /**
   * Un tick de matchmaking : forme les paires (Yu-Gi-Oh!, par cote) et les groupes complets (Commander,
   * par ordre d'arrivée), et les retire atomiquement des files. Un verrou Redis garantit qu'un seul process apparie à la fois.
   */
  async takeMatches(lockMs: number): Promise<QueueMatch[]> {
    const locked = await this.redis.set(this.keys.lock, "1", "PX", lockMs, "NX");
    if (!locked) return [];
    try {
      const taken: QueueMatch[] = [];
      for (const mode of QUEUE_MODES) {
        const size = commanderQueueSize(mode);
        if (size) for (const players of await this.groupsFor(mode, size)) taken.push({ players, mode });
        else for (const [a, b] of await this.pairsFor(mode)) taken.push({ players: [a, b], mode });
      }
      return taken;
    } finally {
      await this.redis.del(this.keys.lock);
    }
  }

  private async groupsFor(mode: QueueMode, size: number): Promise<string[][]> {
    const waiting = await this.redis.zrange(this.keys.queue(mode), 0, -1); // par heure d'arrivée
    const taken: string[][] = [];
    for (let i = 0; i + size <= waiting.length; i += size) {
      const group = waiting.slice(i, i + size);
      const ok = await this.redis.eval(TAKE_GROUP, 2, this.keys.queue(mode), this.keys.joined(mode), ...group);
      if (ok === 1) taken.push(group);
    }
    return taken;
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
  async requeue(userId: string, joinedAt: number, mode: QueueMode = DEFAULT_MODE) {
    const { rating } = await ratingIn(prisma, userId, parseQueueMode(mode).format);
    await this.redis
      .multi()
      .zadd(this.keys.queue(mode), commanderQueueSize(mode) ? joinedAt : rating, userId)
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
