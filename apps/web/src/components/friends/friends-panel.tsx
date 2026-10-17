"use client";

import {
  CHAT_MAX_LENGTH,
  type Challenge,
  type DirectMessage,
  type Friend,
  type FriendPresence,
  type FriendsSnapshot,
} from "@ygo/shared";
import {
  ArrowLeft,
  Check,
  Eye,
  Loader2,
  MessageSquare,
  Send,
  Swords,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import {
  actionErrorMessage,
  formatCountdown,
  type RealtimeSocket,
  useServerClock,
  useSocket,
  useSocketEvent,
} from "@/lib/realtime";
import { formatLabel } from "@/lib/format-label";
import { useFormat } from "@/lib/game";
import { playSound } from "@/lib/sounds";
import { cn } from "@/lib/utils";

const PRESENCE_DOT: Record<FriendPresence, string> = {
  ONLINE: "bg-emerald-500",
  IN_MATCH: "bg-orange-500",
  OFFLINE: "bg-muted-foreground/40",
};

const EMPTY: FriendsSnapshot = { friends: [], requests: [] };

/**
 * Bouton « Amis » de l'en-tête : panneau latéral (liste, demandes, messages privés),
 * défis reçus et notifications. Monté une seule fois pour un joueur connecté.
 */
export function FriendsPanel({ userId }: { userId: string }) {
  const t = useT();
  const format = useFormat();
  const router = useRouter();
  const pathname = usePathname();
  const { socket, connected } = useSocket();
  const [open, setOpen] = useState(false);
  // Le panneau se referme quand on change de page (match lancé, profil ou match d'un ami ouvert…).
  const [openedOn, setOpenedOn] = useState(pathname);
  if (open && openedOn !== pathname) {
    setOpen(false);
    setOpenedOn(pathname);
  }
  const [snapshot, setSnapshot] = useState<FriendsSnapshot>(EMPTY);
  // Dernière liste connue, lue par les gestionnaires d'événements (pseudo de l'expéditeur d'un message).
  const snapshotRef = useRef(snapshot);
  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);
  const [chatWith, setChatWith] = useState<string | null>(null);
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);
  const [incoming, setIncoming] = useState<Challenge[]>([]);
  const [outgoing, setOutgoing] = useState<Challenge | null>(null);
  // Conversation affichée : ses messages ne comptent pas comme non lus.
  const viewingRef = useRef<string | null>(null);
  useEffect(() => {
    viewingRef.current = open ? chatWith : null;
  }, [open, chatWith]);

  const refresh = useCallback(() => {
    socket.emit("friends:list", (response) => {
      if (response.ok) setSnapshot(response.data);
    });
  }, [socket]);

  useEffect(() => {
    if (!connected) return;
    refresh();
    socket.emit(
      "session:get",
      (response) =>
        response.ok && setActiveMatchId(response.data.activeMatchId),
    );
  }, [connected, refresh, socket]);

  useSocketEvent("friends:changed", refresh);
  useSocketEvent(
    "session:active-match",
    useCallback(
      (payload: { matchId: string } | null) =>
        setActiveMatchId(payload?.matchId ?? null),
      [],
    ),
  );

  // Message reçu hors de la conversation ouverte : compteur de non-lus et notification.
  useSocketEvent(
    "dm:message",
    useCallback(
      (message: DirectMessage) => {
        if (message.fromId === userId) return;
        // Conversation ouverte : son seulement si l'onglet est en arrière-plan.
        if (viewingRef.current === message.fromId) {
          if (document.hidden) playSound("message");
          return;
        }
        playSound("message");
        // Notification cliquable : ouvre le panneau sur la conversation avec l'expéditeur.
        const friend = snapshotRef.current.friends.find((f) => f.id === message.fromId);
        if (friend)
          toast.custom((id) => (
            <button
              type="button"
              className="w-full rounded-lg border bg-popover p-4 text-left text-sm text-popover-foreground shadow-lg hover:bg-accent sm:w-[356px]"
              onClick={() => {
                toast.dismiss(id);
                setChatWith(message.fromId);
                setOpenedOn(pathname);
                setOpen(true);
              }}
            >
              <span className="flex items-center gap-2 font-medium">
                <MessageSquare className="size-4 text-primary" />
                {t("friends.messageFrom", { name: friend.username })}
              </span>
              <span className="mt-1 line-clamp-3 block break-words text-muted-foreground">{message.body}</span>
              <span className="mt-1 block text-xs text-primary">{t("friends.openChat")}</span>
            </button>
          ));
        setSnapshot((current) => ({
          ...current,
          friends: current.friends.map((f) =>
            f.id === message.fromId ? { ...f, unread: f.unread + 1 } : f,
          ),
        }));
      },
      [pathname, t, userId],
    ),
  );

  // ─── Défis ──────────────────────────────────────────────────────────
  useSocketEvent(
    "challenge:received",
    useCallback((challenge: Challenge) => {
      playSound("challenge");
      setIncoming((all) => [
        ...all.filter((c) => c.fromId !== challenge.fromId),
        challenge,
      ]);
    }, []),
  );
  useSocketEvent(
    "challenge:closed",
    useCallback(
      (payload: {
        fromId: string;
        toId: string;
        reason: "ACCEPTED" | "DECLINED" | "CANCELLED";
        matchId?: string;
      }) => {
        if (payload.toId === userId) {
          setIncoming((all) => all.filter((c) => c.fromId !== payload.fromId));
          return;
        }
        setOutgoing((current) =>
          current?.toId === payload.toId ? null : current,
        );
        if (payload.reason === "ACCEPTED" && payload.matchId) {
          toast.success(t("friends.challengeAccepted"));
          router.push(`/match/${payload.matchId}`);
        } else if (payload.reason === "DECLINED") {
          toast.info(t("friends.challengeDeclined"));
        }
      },
      [router, t, userId],
    ),
  );

  // Défi dans le jeu choisi dans l'en-tête (Commander : partie à 2 joueurs).
  async function challenge(friend: Friend) {
    const response = await socket.emitWithAck("challenge:send", {
      userId: friend.id,
      format,
    });
    if (response.ok) setOutgoing(response.data);
    else toast.error(actionErrorMessage(response.error));
  }

  function cancelChallenge() {
    if (outgoing) socket.emit("challenge:cancel", { userId: outgoing.toId });
    setOutgoing(null);
  }

  async function respond(challenge: Challenge, accept: boolean) {
    setIncoming((all) => all.filter((c) => c.fromId !== challenge.fromId));
    const response = await socket.emitWithAck("challenge:respond", {
      userId: challenge.fromId,
      accept,
    });
    if (!response.ok) toast.error(actionErrorMessage(response.error));
    else if (response.data.matchId)
      router.push(`/match/${response.data.matchId}`);
  }

  const unread = snapshot.friends.reduce((sum, f) => sum + f.unread, 0);
  const incomingRequests = snapshot.requests.filter(
    (r) => r.direction === "incoming",
  ).length;
  const badge = unread + incomingRequests;
  const chatFriend = chatWith
    ? snapshot.friends.find((f) => f.id === chatWith)
    : undefined;

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="relative"
        onClick={() => {
          setOpen(!open);
          setOpenedOn(pathname);
          if (!open) refresh();
        }}
        aria-label={badge > 0 ? t("friends.buttonBadge", { count: badge }) : t("friends.title")}
        aria-expanded={open}
      >
        <Users className="text-primary" />{" "}
        <span className="max-sm:hidden">{t("friends.title")}</span>
        {badge > 0 && (
          <span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground">
            {badge}
          </span>
        )}
      </Button>

      {/* Portail : l'en-tête (flou d'arrière-plan) piégerait les éléments « fixed ». */}
      {open &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-40 bg-black/40"
              aria-hidden
              onClick={() => setOpen(false)}
            />
            <aside
              role="dialog"
              aria-label={t("friends.title")}
              className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l bg-background shadow-xl sm:w-96"
            >
              {chatFriend ? (
                <ChatView
                  socket={socket}
                  connected={connected}
                  userId={userId}
                  friend={chatFriend}
                  onBack={() => setChatWith(null)}
                  onRead={() =>
                    setSnapshot((current) => ({
                      ...current,
                      friends: current.friends.map((f) =>
                        f.id === chatFriend.id ? { ...f, unread: 0 } : f,
                      ),
                    }))
                  }
                />
              ) : (
                <ListView
                  socket={socket}
                  snapshot={snapshot}
                  activeMatchId={activeMatchId}
                  outgoing={outgoing}
                  onClose={() => setOpen(false)}
                  onChat={setChatWith}
                  onChallenge={challenge}
                  onCancelChallenge={cancelChallenge}
                />
              )}
            </aside>
          </>,
          document.body,
        )}

      {incoming.length > 0 &&
        createPortal(
          <div className="fixed bottom-4 left-1/2 z-50 flex w-80 max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col gap-2">
            {incoming.map((c) => (
              <ChallengeCard
                key={c.fromId}
                challenge={c}
                onRespond={(accept) => respond(c, accept)}
                onExpire={() =>
                  setIncoming((all) => all.filter((x) => x.fromId !== c.fromId))
                }
              />
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

function PresenceAvatar({
  friend,
}: {
  friend: Pick<Friend, "username" | "image"> & { presence?: FriendPresence };
}) {
  return (
    <span className="relative shrink-0">
      <Avatar className="size-8">
        {friend.image && <AvatarImage src={friend.image} alt="" />}
        <AvatarFallback className="text-xs">
          {friend.username.slice(0, 2).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      {friend.presence && (
        <span
          className={cn(
            "absolute -right-0.5 -bottom-0.5 size-3 rounded-full ring-2 ring-background",
            PRESENCE_DOT[friend.presence],
          )}
          data-presence={friend.presence}
          aria-hidden
        />
      )}
    </span>
  );
}

type ListProps = {
  socket: RealtimeSocket;
  snapshot: FriendsSnapshot;
  activeMatchId: string | null;
  outgoing: Challenge | null;
  onClose: () => void;
  onChat: (friendId: string) => void;
  onChallenge: (friend: Friend) => void;
  onCancelChallenge: () => void;
};

function ListView({
  socket,
  snapshot,
  activeMatchId,
  outgoing,
  onClose,
  onChat,
  onChallenge,
  onCancelChallenge,
}: ListProps) {
  const t = useT();
  const format = useFormat();
  const [username, setUsername] = useState("");
  const [pending, setPending] = useState(false);
  const now = useServerClock(0);
  const incoming = snapshot.requests.filter((r) => r.direction === "incoming");
  const sent = snapshot.requests.filter((r) => r.direction === "outgoing");

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (!username.trim()) return;
    setPending(true);
    const response = await socket.emitWithAck("friends:request", {
      username: username.trim(),
    });
    setPending(false);
    if (response.ok) {
      setUsername("");
      toast.success(t("friends.requestSent"));
    } else toast.error(actionErrorMessage(response.error));
  }

  async function act(
    event: "friends:respond" | "friends:remove",
    payload: { userId: string; accept?: boolean },
  ) {
    const response =
      event === "friends:respond"
        ? await socket.emitWithAck(event, {
            userId: payload.userId,
            accept: payload.accept === true,
          })
        : await socket.emitWithAck(event, { userId: payload.userId });
    if (!response.ok) toast.error(actionErrorMessage(response.error));
  }

  return (
    <>
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <Users className="size-5 text-primary" />
        <h2 className="font-semibold">{t("friends.title")}</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          onClick={onClose}
          aria-label={t("common.close")}
        >
          <X />
        </Button>
      </header>

      <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
        <form onSubmit={add} className="flex gap-2">
          <Input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder={t("friends.addPlaceholder")}
            aria-label={t("friends.addLabel")}
            maxLength={30}
          />
          <Button
            type="submit"
            disabled={pending || !username.trim()}
            aria-label={t("friends.addSubmit")}
          >
            {pending ? <Loader2 className="animate-spin" /> : <UserPlus />}
          </Button>
        </form>

        {incoming.length > 0 && (
          <section aria-label={t("friends.incoming")} className="flex flex-col gap-2">
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t("friends.incoming")}
            </h3>
            {incoming.map((r) => (
              <div key={r.id} className="flex items-center gap-3">
                <PresenceAvatar friend={r} />
                <span className="flex-1 truncate font-medium">
                  {r.username}
                </span>
                <Button
                  size="icon-sm"
                  onClick={() =>
                    act("friends:respond", { userId: r.id, accept: true })
                  }
                  aria-label={t("friends.accept", { name: r.username })}
                >
                  <Check />
                </Button>
                <Button
                  size="icon-sm"
                  variant="outline"
                  onClick={() =>
                    act("friends:respond", { userId: r.id, accept: false })
                  }
                  aria-label={t("friends.decline", { name: r.username })}
                >
                  <X />
                </Button>
              </div>
            ))}
          </section>
        )}

        <section aria-label={t("friends.list")} className="flex flex-col gap-1">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {t("friends.count", { count: snapshot.friends.length })}
          </h3>
          {snapshot.friends.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t("friends.empty")}
            </p>
          )}
          {snapshot.friends.map((friend) => {
            const challenged =
              outgoing?.toId === friend.id &&
              new Date(outgoing.expiresAt).getTime() > now;
            const ownMatch =
              friend.matchId !== null && friend.matchId === activeMatchId;
            return (
              <div
                key={friend.id}
                className="group flex items-center gap-3 rounded-lg px-1 py-1.5 hover:bg-muted/50"
                data-friend={friend.username}
              >
                <PresenceAvatar friend={friend} />
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/profile/${friend.username.toLowerCase()}`}
                    className="block truncate font-medium hover:underline"
                    onClick={onClose}
                  >
                    {friend.username}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {challenged
                      ? t("friends.challengeSent", { time: formatCountdown(new Date(outgoing.expiresAt).getTime() - now) })
                      : t(`friends.presence.${friend.presence}`)}
                  </p>
                </div>
                {friend.presence === "IN_MATCH" &&
                  friend.matchId &&
                  !ownMatch &&
                  (friend.spectate === "OK" ? (
                    <Link
                      href={`/watch/${friend.matchId}`}
                      onClick={onClose}
                      className={buttonVariants({
                        size: "icon-sm",
                        variant: "outline",
                      })}
                      aria-label={t("friends.watch", { name: friend.username })}
                      title={t("friends.watchTitle")}
                    >
                      <Eye />
                    </Link>
                  ) : (
                    <span title={friend.spectate ? t(`errors.${friend.spectate}`) : undefined}>
                      <Button
                        size="icon-sm"
                        variant="outline"
                        disabled
                        aria-label={t("friends.watchImpossible", { name: friend.username })}
                      >
                        <Eye />
                      </Button>
                    </span>
                  ))}
                {friend.presence === "ONLINE" &&
                  !activeMatchId &&
                  (challenged ? (
                    <Button
                      size="icon-sm"
                      variant="outline"
                      onClick={onCancelChallenge}
                      aria-label={t("friends.cancelChallenge", { name: friend.username })}
                      title={t("friends.cancelChallengeTitle")}
                    >
                      <X />
                    </Button>
                  ) : (
                    <Button
                      size="icon-sm"
                      variant="outline"
                      onClick={() => onChallenge(friend)}
                      aria-label={t("friends.challenge", { name: friend.username })}
                      title={format === "MTG_COMMANDER" ? t("friends.challengeCommanderTitle") : t("friends.challengeTitle")}
                    >
                      <Swords />
                    </Button>
                  ))}
                <Button
                  size="icon-sm"
                  variant="outline"
                  className="relative"
                  onClick={() => onChat(friend.id)}
                  aria-label={t("friends.chat", { name: friend.username })}
                >
                  <MessageSquare />
                  {friend.unread > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-4 rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground">
                      {friend.unread}
                    </span>
                  )}
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="text-muted-foreground"
                  onClick={() => {
                    if (
                      window.confirm(t("friends.removeConfirm", { name: friend.username }))
                    )
                      void act("friends:remove", { userId: friend.id });
                  }}
                  aria-label={t("friends.remove", { name: friend.username })}
                  title={t("friends.removeTitle")}
                >
                  <UserMinus />
                </Button>
              </div>
            );
          })}
        </section>

        {sent.length > 0 && (
          <section
            aria-label={t("friends.outgoing")}
            className="flex flex-col gap-2"
          >
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t("friends.outgoing")}
            </h3>
            {sent.map((r) => (
              <div key={r.id} className="flex items-center gap-3">
                <PresenceAvatar friend={r} />
                <span className="flex-1 truncate text-sm">{r.username}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => act("friends:remove", { userId: r.id })}
                  aria-label={t("friends.cancelRequest", { name: r.username })}
                >
                  {t("common.cancel")}
                </Button>
              </div>
            ))}
          </section>
        )}
      </div>
    </>
  );
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });

type ChatProps = {
  socket: RealtimeSocket;
  connected: boolean;
  userId: string;
  friend: Friend;
  onBack: () => void;
  onRead: () => void;
};

function ChatView({
  socket,
  connected,
  userId,
  friend,
  onBack,
  onRead,
}: ChatProps) {
  const t = useT();
  const [messages, setMessages] = useState<DirectMessage[] | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const friendId = friend.id;

  useEffect(() => {
    if (!connected) return;
    socket.emit("dm:history", { userId: friendId }, (response) => {
      if (!response.ok) return;
      onRead();
      // Fusion : un message reçu pendant la requête ne doit pas être perdu.
      setMessages((live) => {
        const byId = new Map(
          [...response.data, ...(live ?? [])].map((m) => [m.id, m]),
        );
        return [...byId.values()].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        );
      });
    });
    // onRead change à chaque rendu du parent : seule la conversation ouverte compte ici.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, connected, friendId]);

  useEffect(() => {
    const onMessage = (message: DirectMessage) => {
      const mine = message.fromId === userId && message.toId === friendId;
      const theirs = message.fromId === friendId && message.toId === userId;
      if (!mine && !theirs) return;
      setMessages((all) =>
        all?.some((m) => m.id === message.id) ? all : [...(all ?? []), message],
      );
      if (theirs) socket.emit("dm:read", { userId: friendId });
    };
    socket.on("dm:message", onMessage);
    return () => {
      socket.off("dm:message", onMessage);
    };
  }, [socket, userId, friendId]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setPending(true);
    const response = await socket.emitWithAck("dm:send", {
      userId: friendId,
      body,
    });
    setPending(false);
    if (response.ok) {
      setDraft("");
      setMessages((all) =>
        all?.some((m) => m.id === response.data.id)
          ? all
          : [...(all ?? []), response.data],
      );
    } else
      toast.error(
        response.error === "MESSAGE_INVALID"
          ? t("friends.messageInvalid")
          : actionErrorMessage(response.error),
      );
  }

  return (
    <>
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onBack}
          aria-label={t("friends.back")}
        >
          <ArrowLeft />
        </Button>
        <PresenceAvatar friend={friend} />
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{friend.username}</h2>
          <p className="text-xs text-muted-foreground">
            {t(`friends.presence.${friend.presence}`)}
          </p>
        </div>
      </header>
      <div
        ref={listRef}
        className="flex flex-1 flex-col gap-2 overflow-y-auto p-4"
        aria-label={t("friends.conversation", { name: friend.username })}
        role="log"
      >
        {messages === null && (
          <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
        )}
        {messages?.length === 0 && (
          <p className="text-center text-sm text-muted-foreground">
            {t("friends.noMessages")}
          </p>
        )}
        {messages?.map((m) => {
          const mine = m.fromId === userId;
          return (
            <div
              key={m.id}
              className={cn(
                "flex max-w-[85%] flex-col",
                mine ? "items-end self-end" : "items-start",
              )}
            >
              <p
                className={cn(
                  "rounded-2xl px-3 py-1.5 text-sm break-words whitespace-pre-wrap",
                  mine ? "bg-primary text-primary-foreground" : "bg-muted",
                )}
              >
                {m.body}
              </p>
              <span className="mt-0.5 text-[10px] text-muted-foreground">
                {time(m.createdAt)}
              </span>
            </div>
          );
        })}
      </div>
      <form onSubmit={send} className="flex gap-2 border-t p-3">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("friends.messageTo", { name: friend.username })}
          aria-label={t("friends.yourMessage")}
          maxLength={CHAT_MAX_LENGTH}
          autoFocus
        />
        <Button
          type="submit"
          disabled={pending || !draft.trim()}
          aria-label={t("common.send")}
        >
          <Send />
        </Button>
      </form>
    </>
  );
}

function ChallengeCard({
  challenge,
  onRespond,
  onExpire,
}: {
  challenge: Challenge;
  onRespond: (accept: boolean) => void;
  onExpire: () => void;
}) {
  const t = useT();
  const now = useServerClock(0);
  const remaining = new Date(challenge.expiresAt).getTime() - now;
  useEffect(() => {
    if (remaining <= 0) onExpire();
  }, [remaining, onExpire]);

  return (
    <div
      role="alertdialog"
      aria-label={t("friends.challengeFrom", { name: challenge.fromName })}
      className="rounded-xl border border-primary/40 bg-card p-4 shadow-lg"
    >
      <p className="flex items-center gap-2 font-semibold">
        <Swords className="size-4 text-primary" />{" "}
        {t("friends.challenged", { name: challenge.fromName })}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {formatLabel(t, challenge.format ?? "YGO_STANDARD")} · {t("friends.challengeExpires", { time: formatCountdown(remaining) })}
      </p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" className="flex-1" onClick={() => onRespond(true)}>
          <Check /> {t("friends.acceptShort")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          onClick={() => onRespond(false)}
        >
          <X /> {t("friends.declineShort")}
        </Button>
      </div>
    </div>
  );
}
