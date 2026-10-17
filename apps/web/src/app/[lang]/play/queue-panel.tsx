"use client";

import { COMMANDER_PLAYER_COUNTS, commanderQueueSize, type FormatId, parseQueueMode, type QueueMode, type QueueStatus, ratingWindow } from "@ygo/shared";
import { Handshake, Loader2, Swords, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { actionErrorMessage, formatCountdown, useServerClock, useSocket, useSocketEvent } from "@/lib/realtime";

/** Recherche d'un match dans le format choisi (classé / non classé, ou Commander à 2, 3 ou 4 joueurs). */
export function QueuePanel({ format = "YGO_STANDARD" }: { format?: FormatId }) {
  const t = useT();
  const router = useRouter();
  const { socket, connected } = useSocket();
  const [status, setStatus] = useState<QueueStatus>({ inQueue: false });
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const now = useServerClock(0);

  useEffect(() => {
    if (!connected) return;
    socket.emit("session:get", (response) => {
      if (!response.ok) return;
      setStatus(response.data.queue);
      setActiveMatchId(response.data.activeMatchId);
    });
  }, [socket, connected]);

  useSocketEvent("queue:status", setStatus);
  useSocketEvent(
    "session:active-match",
    useCallback((payload: { matchId: string } | null) => setActiveMatchId(payload?.matchId ?? null), []),
  );
  useSocketEvent(
    "match:found",
    useCallback(
      ({ matchId }: { matchId: string }) => {
        toast.success(t("play.found"));
        router.push(`/match/${matchId}`);
      },
      [router, t],
    ),
  );

  async function join(mode: QueueMode) {
    setPending(true);
    const response = await socket.emitWithAck("queue:join", { mode });
    setPending(false);
    if (response.ok) setStatus(response.data);
    else toast.error(actionErrorMessage(response.error));
  }

  async function leave() {
    setPending(true);
    const response = await socket.emitWithAck("queue:leave");
    setPending(false);
    if (response.ok) setStatus(response.data);
  }

  if (activeMatchId) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm">{t("play.activeMatch")}</p>
        <Link href={`/match/${activeMatchId}`} className={buttonVariants({ size: "lg" })}>
          <Swords /> {t("play.rejoin")}
        </Link>
      </div>
    );
  }

  if (status.inQueue && commanderQueueSize(status.mode)) {
    const size = commanderQueueSize(status.mode)!;
    const waited = now - new Date(status.since).getTime();
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-6 text-center">
        <Loader2 className="size-8 animate-spin text-primary" />
        <div>
          <p className="font-medium">{t("play.searchingCommander", { count: size })}</p>
          <p className="text-sm text-muted-foreground">
            {formatCountdown(waited)} · <span aria-label={t("play.waitingLabel")}>{t("play.waiting", { waiting: status.waiting, total: size })}</span>
          </p>
        </div>
        <Button variant="outline" onClick={leave} disabled={pending}>
          <X /> {t("common.cancel")}
        </Button>
      </div>
    );
  }

  if (status.inQueue) {
    const waited = now - new Date(status.since).getTime();
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-6 text-center">
        <Loader2 className="size-8 animate-spin text-primary" />
        <div>
          <p className="font-medium">
            {parseQueueMode(status.mode).ranked ? t("play.searchingRanked") : t("play.searchingUnranked")}
          </p>
          <p className="text-sm text-muted-foreground">
            {formatCountdown(waited)} · {t("play.window", { window: ratingWindow(waited) })}
          </p>
        </div>
        <Button variant="outline" onClick={leave} disabled={pending}>
          <X /> {t("common.cancel")}
        </Button>
      </div>
    );
  }

  if (format === "MTG_COMMANDER") {
    return (
      <div className="flex flex-col gap-2">
        <div className="grid gap-2 sm:grid-cols-3">
          {COMMANDER_PLAYER_COUNTS.map((count) => (
            <Button
              key={count}
              size="lg"
              variant={count === 4 ? "default" : "outline"}
              onClick={() => join(`MTG_COMMANDER:${count}`)}
              disabled={!connected || pending}
            >
              <Users /> {t("commander.players", { count })}
            </Button>
          ))}
        </div>
        {!connected && <p className="text-center text-xs text-muted-foreground">{t("play.connecting")}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <Button size="lg" onClick={() => join(`${format}:RANKED` as QueueMode)} disabled={!connected || pending}>
          <Swords /> {t("match.ranked")}
        </Button>
        <Button size="lg" variant="outline" onClick={() => join(`${format}:UNRANKED` as QueueMode)} disabled={!connected || pending}>
          <Handshake /> {t("match.unranked")}
        </Button>
      </div>
      {!connected && (
        <p className="text-center text-xs text-muted-foreground">{t("play.connecting")}</p>
      )}
    </div>
  );
}
