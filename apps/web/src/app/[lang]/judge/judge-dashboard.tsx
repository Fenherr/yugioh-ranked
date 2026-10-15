"use client";

import type { JudgeCallSummary } from "@ygo/shared";
import { Bell, Eye, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { actionErrorMessage, useServerClock, useSocket } from "@/lib/realtime";

const waited = (t: ReturnType<typeof useT>, iso: string, now: number) => {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  return minutes < 1 ? t("judge.justNow") : t("judge.minutesAgo", { count: minutes });
};

export function JudgeDashboard({ userId }: { userId: string }) {
  const t = useT();
  const router = useRouter();
  const { socket, connected } = useSocket();
  const [calls, setCalls] = useState<JudgeCallSummary[] | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const knownOpen = useRef<Set<string> | null>(null);
  const now = useServerClock(0);

  useEffect(() => {
    if (!connected) return;
    socket.emit("judge:subscribe", (response) => {
      if (response.ok) setCalls(response.data);
      else toast.error(actionErrorMessage(response.error));
    });
  }, [socket, connected]);

  useEffect(() => {
    socket.on("judge:calls", setCalls);
    return () => {
      socket.off("judge:calls", setCalls);
    };
  }, [socket]);

  // Nouveaux appels : notification + compteur dans le titre de l'onglet.
  const open = calls?.filter((c) => c.status === "OPEN") ?? [];
  useEffect(() => {
    if (!calls) return;
    const ids = new Set(calls.filter((c) => c.status === "OPEN").map((c) => c.id));
    if (knownOpen.current) {
      for (const call of calls) {
        if (call.status === "OPEN" && !knownOpen.current.has(call.id)) {
          toast.info(t("judge.newCall", { players: call.players.join(" vs ") }), { icon: <Bell className="size-4" /> });
        }
      }
    }
    knownOpen.current = ids;
    const base = t("judge.title");
    document.title = ids.size > 0 ? `(${ids.size}) ${base}` : base;
  }, [calls, t]);

  async function take(call: JudgeCallSummary) {
    setPending(call.id);
    const response = await socket.emitWithAck("judge:take", { callId: call.id });
    setPending(null);
    if (response.ok) router.push(`/judge/matches/${response.data.matchId}`);
    else toast.error(actionErrorMessage(response.error));
  }

  if (!calls) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t("judge.connecting")}
      </div>
    );
  }

  if (calls.length === 0) {
    return <p className="rounded-xl border p-10 text-center text-sm text-muted-foreground">{t("judge.none")}</p>;
  }

  return (
    <ul className="flex flex-col gap-3">
      {calls.map((call) => {
        const mine = call.judge?.id === userId;
        return (
          <li
            key={call.id}
            className={`flex flex-wrap items-center gap-3 rounded-xl border p-4 ${call.status === "OPEN" ? "border-primary/50 bg-primary/5" : ""}`}
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {call.players[0]} <span className="text-muted-foreground">vs</span> {call.players[1]}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("judge.calledBy", { name: call.openedBy, when: waited(t, call.createdAt, now) })}
                {call.judge && ` · ${t("judge.takenBy", { name: mine ? t("judge.you") : call.judge.name })}`}
              </p>
            </div>
            {call.status === "OPEN" ? (
              <Button onClick={() => take(call)} disabled={pending !== null}>
                {pending === call.id ? <Loader2 className="animate-spin" /> : null} {t("judge.take")}
              </Button>
            ) : (
              <Link href={`/judge/matches/${call.matchId}`} className={buttonVariants({ variant: mine ? "default" : "outline" })}>
                <Eye /> {mine ? t("judge.join") : t("judge.observe")}
              </Link>
            )}
          </li>
        );
      })}
      {open.length === 0 && <li className="text-center text-xs text-muted-foreground">{t("judge.allTaken")}</li>}
    </ul>
  );
}
