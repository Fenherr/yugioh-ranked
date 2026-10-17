"use client";

import { GAMES, type GameKind, type JudgeCallSummary } from "@ygo/shared";
import { Bell, Eye, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { formatLabel } from "@/lib/format-label";
import { actionErrorMessage, type RealtimeSocket, useServerClock, useSocket } from "@/lib/realtime";
import { setJudgeGamesAction } from "./actions";

const waited = (t: ReturnType<typeof useT>, iso: string, now: number) => {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  return minutes < 1 ? t("judge.justNow") : t("judge.minutesAgo", { count: minutes });
};

export function JudgeDashboard({ userId, initialGames }: { userId: string; initialGames: GameKind[] }) {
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

  const gamePicker = (
    <JudgeGames
      socket={socket}
      initial={initialGames}
      onSaved={(next) => setCalls(next)}
    />
  );

  if (!calls) {
    return (
      <div className="flex flex-col gap-4">
        {gamePicker}
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> {t("judge.connecting")}
        </div>
      </div>
    );
  }

  if (calls.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        {gamePicker}
        <p className="rounded-xl border p-10 text-center text-sm text-muted-foreground">{t("judge.none")}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
    {gamePicker}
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
                <span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-xs font-normal">{formatLabel(t, call.format)}</span>
                {call.players.join(call.players.length === 2 ? " vs " : " · ")}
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
    </div>
  );
}

/** Jeux arbitrés : seuls les appels de ces jeux arrivent (liste et alertes sonores). */
function JudgeGames({
  socket,
  initial,
  onSaved,
}: {
  socket: RealtimeSocket;
  initial: GameKind[];
  onSaved: (calls: JudgeCallSummary[]) => void;
}) {
  const t = useT();
  const [games, setGames] = useState(initial);
  const [pending, startTransition] = useTransition();

  function toggle(game: GameKind, checked: boolean) {
    const next = checked ? [...games, game] : games.filter((g) => g !== game);
    if (next.length === 0) return void toast.error(t("judge.games.atLeastOne"));
    setGames(next);
    startTransition(async () => {
      const result = await setJudgeGamesAction(next);
      if (!result.ok) {
        setGames(games);
        return void toast.error(t("settings.notSaved"));
      }
      // Nouvel abonnement : le serveur relit les jeux choisis et renvoie la liste filtrée.
      socket.emit("judge:subscribe", (response) => response.ok && onSaved(response.data));
      toast.success(t("judge.games.saved"));
    });
  }

  return (
    <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-4 py-3 text-sm">
      <legend className="px-1 text-xs text-muted-foreground">{t("judge.games.title")}</legend>
      {GAMES.map((game) => (
        <label key={game} className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={games.includes(game)}
            disabled={pending}
            onChange={(event) => toggle(game, event.target.checked)}
          />
          {t(`games.${game}`)}
        </label>
      ))}
    </fieldset>
  );
}
