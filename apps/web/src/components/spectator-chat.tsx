"use client";

import { CHAT_MAX_LENGTH, type SpectatorChatMessage } from "@ygo/shared";
import { MessageSquare, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { actionErrorMessage, type RealtimeSocket } from "@/lib/realtime";
import { cn } from "@/lib/utils";

/** Chat entre spectateurs d'un match : les joueurs ne le voient pas (aucun conseil ne peut leur parvenir). */
export function SpectatorChat({
  socket,
  connected,
  matchId,
  userId,
  joins,
}: {
  socket: RealtimeSocket;
  connected: boolean;
  matchId: string;
  userId: string;
  /** Nombre d'entrées dans la salle du match : l'historique est (re)demandé après chacune. */
  joins: number;
}) {
  const t = useT();
  const [messages, setMessages] = useState<SpectatorChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const joined = joins > 0;

  // Historique à chaque (re)connexion, fusionné avec les messages reçus en direct entre-temps.
  useEffect(() => {
    if (!connected || joins === 0) return;
    socket.emit("watch:chat-history", { matchId }, (response) => {
      if (!response.ok) return;
      setMessages((live) => {
        const byId = new Map([...response.data, ...live].map((m) => [m.id, m]));
        return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
    });
  }, [socket, connected, joins, matchId]);

  useEffect(() => {
    const onMessage = (message: SpectatorChatMessage) => {
      if (message.matchId !== matchId) return;
      setMessages((all) => (all.some((m) => m.id === message.id) ? all : [...all, message]));
    };
    socket.on("watch:chat-message", onMessage);
    return () => {
      socket.off("watch:chat-message", onMessage);
    };
  }, [socket, matchId]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setPending(true);
    const response = await socket.emitWithAck("watch:chat-send", { matchId, body });
    setPending(false);
    if (response.ok) setDraft("");
    else toast.error(response.error === "CONFLICT" ? t("chat.flood") : actionErrorMessage(response.error));
  }

  return (
    <section aria-label={t("watch.chat.region")} className="flex flex-col rounded-xl border bg-card">
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <MessageSquare className="size-4 text-primary" />
        <h2 className="text-sm font-semibold">{t("watch.chat.title")}</h2>
        <span className="ml-auto text-xs text-muted-foreground">{t("watch.chat.hint")}</span>
      </header>
      <div ref={listRef} className="flex h-64 flex-col gap-1.5 overflow-y-auto p-3 text-sm" aria-live="polite">
        {messages.length === 0 && <p className="m-auto text-xs text-muted-foreground">{t("watch.chat.empty")}</p>}
        {messages.map((message) => (
          <p key={message.id} className="break-words whitespace-pre-wrap">
            <span className={cn("font-semibold", message.author.id === userId ? "text-primary" : "text-foreground")}>
              {message.author.name}
            </span>{" "}
            <span className="text-xs text-muted-foreground">
              {new Date(message.createdAt).toLocaleTimeString(t.intl, { hour: "2-digit", minute: "2-digit" })}
            </span>{" "}
            {message.body}
          </p>
        ))}
      </div>
      <form onSubmit={send} className="flex gap-2 border-t p-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={CHAT_MAX_LENGTH}
          placeholder={t("watch.chat.placeholder")}
          aria-label={t("chat.message")}
          disabled={!joined}
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
        />
        <Button type="submit" size="sm" disabled={pending || !joined || !draft.trim()} aria-label={t("common.send")}>
          <Send />
        </Button>
      </form>
    </section>
  );
}
