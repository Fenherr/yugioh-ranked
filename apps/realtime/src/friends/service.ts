import { prisma } from "@ygo/db";
import {
  type ActionError,
  CHAT_MAX_LENGTH,
  type DirectMessage,
  type Friend,
  type FriendPresence,
  type FriendRequest,
  type FriendsSnapshot,
  MAX_FRIENDS,
} from "@ygo/shared";

type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: ActionError };

/** Situation d'un joueur, fournie par le serveur temps réel (sockets connectés, match en cours, spectateurs). */
export type PresenceInfo = {
  presence: FriendPresence;
  matchId: string | null;
  spectate: Friend["spectate"];
};

export type FriendServiceDeps = {
  presenceOf: (userIds: string[]) => Promise<Map<string, PresenceInfo>>;
  /** Prévient un joueur que sa liste d'amis a changé. */
  notifyChanged: (userId: string) => void;
  sendMessage: (message: DirectMessage) => void;
};

const DM_HISTORY_LIMIT = 100;
/** Anti-flood : au plus 5 messages par tranche de 5 secondes et par personne. */
const FLOOD_WINDOW_MS = 5_000;
const FLOOD_MAX = 5;

const nameOf = (u: { username: string | null; displayUsername: string | null }) => u.displayUsername ?? u.username ?? "?";
const userSelect = { id: true, username: true, displayUsername: true, image: true } as const;
const pairWhere = (a: string, b: string) => ({
  OR: [
    { requesterId: a, addresseeId: b },
    { requesterId: b, addresseeId: a },
  ],
});

/** Liste d'amis (demandes, acceptation, retrait) et messages privés entre amis. */
export class FriendService {
  private readonly recentMessages = new Map<string, number[]>();

  constructor(private readonly deps: FriendServiceDeps) {}

  /** Identifiants des amis (demandes acceptées) d'un joueur. */
  async friendIds(userId: string): Promise<string[]> {
    const rows = await prisma.friendship.findMany({
      where: { status: "ACCEPTED", OR: [{ requesterId: userId }, { addresseeId: userId }] },
      select: { requesterId: true, addresseeId: true },
    });
    return rows.map((r) => (r.requesterId === userId ? r.addresseeId : r.requesterId));
  }

  async areFriends(a: string, b: string) {
    return (await prisma.friendship.count({ where: { status: "ACCEPTED", ...pairWhere(a, b) } })) > 0;
  }

  async list(userId: string): Promise<FriendsSnapshot> {
    const rows = await prisma.friendship.findMany({
      where: { OR: [{ requesterId: userId }, { addresseeId: userId }] },
      select: { status: true, requesterId: true, requester: { select: userSelect }, addressee: { select: userSelect } },
    });
    const accepted = rows.filter((r) => r.status === "ACCEPTED").map((r) => (r.requesterId === userId ? r.addressee : r.requester));
    const [presence, unread] = await Promise.all([
      this.deps.presenceOf(accepted.map((f) => f.id)),
      prisma.directMessage.groupBy({
        by: ["senderId"],
        where: { recipientId: userId, readAt: null },
        _count: { _all: true },
      }),
    ]);
    const unreadBy = new Map(unread.map((u) => [u.senderId, u._count._all]));
    const order: Record<FriendPresence, number> = { IN_MATCH: 0, ONLINE: 1, OFFLINE: 2 };

    const friends = accepted
      .map((f): Friend => {
        const info = presence.get(f.id) ?? { presence: "OFFLINE", matchId: null, spectate: null };
        return { id: f.id, username: nameOf(f), image: f.image, ...info, unread: unreadBy.get(f.id) ?? 0 };
      })
      .sort((a, b) => order[a.presence] - order[b.presence] || a.username.localeCompare(b.username, "fr"));

    const requests = rows
      .filter((r) => r.status === "PENDING")
      .map((r): FriendRequest => {
        const incoming = r.requesterId !== userId;
        const other = incoming ? r.requester : r.addressee;
        return { id: other.id, username: nameOf(other), image: other.image, direction: incoming ? "incoming" : "outgoing" };
      });
    return { friends, requests };
  }

  /** Demande d'ami par pseudo. Si l'autre joueur nous avait déjà fait une demande, elle est acceptée. */
  async request(userId: string, rawUsername: unknown): Promise<Result> {
    const username = String(rawUsername ?? "").trim().toLowerCase();
    const target = username
      ? await prisma.user.findUnique({ where: { username }, select: { id: true } })
      : null;
    if (!target) return { ok: false, error: "USER_NOT_FOUND" };
    if (target.id === userId) return { ok: false, error: "FRIEND_SELF" };

    const existing = await prisma.friendship.findFirst({ where: pairWhere(userId, target.id) });
    if (existing?.status === "ACCEPTED") return { ok: false, error: "ALREADY_FRIENDS" };
    if (existing && existing.requesterId === userId) return { ok: false, error: "REQUEST_PENDING" };
    if (existing) return this.respond(userId, target.id, true);

    const count = await prisma.friendship.count({ where: { OR: [{ requesterId: userId }, { addresseeId: userId }] } });
    if (count >= MAX_FRIENDS) return { ok: false, error: "FRIENDS_LIMIT" };

    await prisma.friendship.create({ data: { requesterId: userId, addresseeId: target.id } });
    this.notify(userId, target.id);
    return { ok: true, data: undefined };
  }

  /** Accepte ou refuse une demande reçue de `fromId`. */
  async respond(userId: string, fromId: string, accept: boolean): Promise<Result> {
    const where = { requesterId: fromId, addresseeId: userId, status: "PENDING" as const };
    if (accept) {
      const { count } = await prisma.friendship.updateMany({ where, data: { status: "ACCEPTED", acceptedAt: new Date() } });
      if (count === 0) return { ok: false, error: "NOT_FOUND" };
    } else {
      await prisma.friendship.deleteMany({ where });
    }
    this.notify(userId, fromId);
    return { ok: true, data: undefined };
  }

  /** Retire un ami, ou annule une demande envoyée. Les messages échangés restent, mais plus aucun ne peut être envoyé. */
  async remove(userId: string, otherId: string): Promise<Result> {
    await prisma.friendship.deleteMany({ where: pairWhere(userId, otherId) });
    this.notify(userId, otherId);
    return { ok: true, data: undefined };
  }

  // ─── Messages privés ────────────────────────────────────────────────

  async history(userId: string, otherId: string): Promise<Result<DirectMessage[]>> {
    if (!(await this.areFriends(userId, otherId))) return { ok: false, error: "NOT_FRIENDS" };
    const rows = await prisma.directMessage.findMany({
      where: {
        OR: [
          { senderId: userId, recipientId: otherId },
          { senderId: otherId, recipientId: userId },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: DM_HISTORY_LIMIT,
    });
    await this.markRead(userId, otherId);
    return { ok: true, data: rows.reverse().map(toPublic) };
  }

  async markRead(userId: string, otherId: string) {
    await prisma.directMessage.updateMany({
      where: { senderId: otherId, recipientId: userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  async send(userId: string, otherId: string, rawBody: unknown): Promise<Result<DirectMessage>> {
    const body = typeof rawBody === "string" ? rawBody.trim() : "";
    if (!body || body.length > CHAT_MAX_LENGTH || this.flooding(userId)) return { ok: false, error: "MESSAGE_INVALID" };
    if (!(await this.areFriends(userId, otherId))) return { ok: false, error: "NOT_FRIENDS" };
    const row = await prisma.directMessage.create({ data: { senderId: userId, recipientId: otherId, body } });
    const message = toPublic(row);
    this.deps.sendMessage(message);
    return { ok: true, data: message };
  }

  private flooding(userId: string) {
    const now = Date.now();
    const recent = (this.recentMessages.get(userId) ?? []).filter((t) => now - t < FLOOD_WINDOW_MS);
    recent.push(now);
    this.recentMessages.set(userId, recent);
    return recent.length > FLOOD_MAX;
  }

  private notify(...userIds: string[]) {
    for (const id of userIds) this.deps.notifyChanged(id);
  }
}

function toPublic(row: { id: string; senderId: string; recipientId: string; body: string; createdAt: Date }): DirectMessage {
  return { id: row.id, fromId: row.senderId, toId: row.recipientId, body: row.body, createdAt: row.createdAt.toISOString() };
}
