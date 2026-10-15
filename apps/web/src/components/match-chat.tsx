"use client";

import { CHAT_MAX_LENGTH, type ChatMessage, type PublicMatch } from "@ygo/shared";
import { ChevronDown, Gavel, Loader2, MessageSquare, Send } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { rich } from "@/i18n/rich";
import { actionErrorMessage, type RealtimeSocket } from "@/lib/realtime";
import { cn } from "@/lib/utils";

type Props = {
  socket: RealtimeSocket;
  connected: boolean;
  matchId: string;
  userId: string;
  judgeCall: PublicMatch["judgeCall"];
  /** Joueur : peut appeler un judge (match non terminé). */
  canCall?: boolean;
  /** Côté joueur, des judges observent le match. */
  watchingJudges?: number;
  /** Le chat est replié par défaut côté joueur, toujours ouvert côté judge. */
  collapsible?: boolean;
  /**
   * État ouvert / replié contrôlé par le parent : il survit ainsi à un changement de mise en page
   * (le composant peut être remonté ailleurs, par exemple à la fin du match).
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

export function MatchChat({
  socket,
  connected,
  matchId,
  userId,
  judgeCall,
  canCall,
  watchingJudges = 0,
  collapsible = false,
  open: controlledOpen,
  onOpenChange,
}: Props) {
  const t = useT();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [innerOpen, setInnerOpen] = useState(!collapsible);
  const open = controlledOpen ?? innerOpen;
  const setOpen = onOpenChange ?? setInnerOpen;
  const [unread, setUnread] = useState(0);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  // Ouvrir le chat remet le compteur de non-lus à zéro.
  const openChat = useCallback(() => {
    setOpen(true);
    setUnread(0);
  }, [setOpen]);

  // Historique à chaque (re)connexion, puis messages en direct.
  useEffect(() => {
    if (!connected) return;
    socket.emit("chat:history", { matchId }, (response) => {
      if (!response.ok) return;
      // Fusion (et non remplacement) : un message reçu en direct pendant la requête ne doit pas être perdu.
      setMessages((live) => {
        const byId = new Map([...response.data, ...live].map((m) => [m.id, m]));
        return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
    });
  }, [socket, connected, matchId]);

  useEffect(() => {
    const onMessage = (message: ChatMessage) => {
      if (message.matchId !== matchId) return;
      setMessages((all) => (all.some((m) => m.id === message.id) ? all : [...all, message]));
      if (message.author?.id === userId) return;
      // Un message du judge ou du système ouvre le chat ; sinon, compteur de non-lus.
      if (message.author === null || message.author.role === "judge") openChat();
      else if (!openRef.current) setUnread((n) => n + 1);
    };
    socket.on("chat:message", onMessage);
    return () => {
      socket.off("chat:message", onMessage);
    };
  }, [socket, matchId, userId, openChat]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, open]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setPending(true);
    const response = await socket.emitWithAck("chat:send", { matchId, body });
    setPending(false);
    if (response.ok) setDraft("");
    else toast.error(response.error === "CONFLICT" ? t("chat.flood") : actionErrorMessage(response.error));
  }

  async function callJudge() {
    const response = await socket.emitWithAck("judge:call", { matchId });
    if (response.ok) openChat();
    else toast.error(actionErrorMessage(response.error));
  }

  return (
    <section aria-label={t("chat.region")} className="flex flex-col rounded-xl border bg-card">
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <MessageSquare className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">{t("chat.title")}</h2>
        {unread > 0 && (
          <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground" aria-label={t("chat.unread", { count: unread })}>
            {unread}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          {canCall && !judgeCall && (
            <Button size="sm" variant="outline" onClick={callJudge}>
              <Gavel /> {t("chat.callJudge")}
            </Button>
          )}
          {collapsible && (
            <Button size="icon-sm" variant="ghost" aria-label={open ? t("chat.collapse") : t("chat.open")} aria-expanded={open} onClick={() => (open ? setOpen(false) : openChat())}>
              <ChevronDown className={cn("transition-transform", !open && "-rotate-90")} />
            </Button>
          )}
        </div>
      </header>

      {judgeCall && (
        <p role="status" className="flex items-center gap-2 border-b bg-primary/5 px-3 py-1.5 text-xs">
          {judgeCall.status === "OPEN" ? (
            <>
              <Loader2 className="size-3 animate-spin" /> {t("chat.waitingJudge")}
            </>
          ) : judgeCall.judgeId === userId ? (
            <>
              <Gavel className="size-3 text-primary" /> {t("chat.youTook")}
            </>
          ) : (
            <>
              <Gavel className="size-3 text-primary" />{" "}
              {rich(t("chat.judgeWithYou", { name: "<b>x</b>" }), { b: () => <strong>{judgeCall.judgeName}</strong> })}
            </>
          )}
        </p>
      )}
      {!judgeCall && watchingJudges > 0 && (
        <p className="border-b px-3 py-1.5 text-xs text-muted-foreground">{t("chat.judgeWatching")}</p>
      )}

      {open && (
        <>
          <div ref={listRef} className="flex max-h-72 min-h-24 flex-col gap-2 overflow-y-auto p-3 text-sm" aria-live="polite">
            {messages.length === 0 && <p className="m-auto text-xs text-muted-foreground">{t("chat.empty")}</p>}
            {messages.map((message) =>
              message.author === null ? (
                <p key={message.id} className="text-center text-xs text-muted-foreground italic">
                  {message.body} <span className="not-italic">· {time(message.createdAt)}</span>
                </p>
              ) : (
                <div
                  key={message.id}
                  className={cn(
                    "flex max-w-[85%] flex-col rounded-lg px-2.5 py-1.5",
                    message.author.id === userId ? "self-end bg-muted" : "self-start border",
                    message.author.role === "judge" && "border-primary/50 bg-primary/10",
                  )}
                >
                  <span className="text-xs text-muted-foreground">
                    {message.author.role === "judge" && <Gavel className="mr-1 inline size-3 text-primary" aria-label={t("nav.judge")} />}
                    {message.author.id === userId ? "Vous" : message.author.name} · {time(message.createdAt)}
                  </span>
                  <span className="break-words whitespace-pre-wrap">{message.body}</span>
                </div>
              ),
            )}
          </div>
          <form onSubmit={send} className="flex gap-2 border-t p-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={CHAT_MAX_LENGTH}
              placeholder={t("chat.placeholder")}
              aria-label={t("chat.message")}
              className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
            />
            <Button type="submit" size="sm" disabled={pending || !draft.trim()} aria-label={t("common.send")}>
              <Send />
            </Button>
          </form>
        </>
      )}
    </section>
  );
}
