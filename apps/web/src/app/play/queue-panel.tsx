"use client";

import { type QueueStatus, ratingWindow } from "@ygo/shared";
import { Loader2, Swords, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { actionErrorMessage, formatCountdown, useServerClock, useSocket, useSocketEvent } from "@/lib/realtime";

export function QueuePanel() {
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
        toast.success("Adversaire trouvé !");
        router.push(`/match/${matchId}`);
      },
      [router],
    ),
  );

  async function join() {
    setPending(true);
    const response = await socket.emitWithAck("queue:join");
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
        <p className="text-sm">Vous avez un match en cours.</p>
        <Link href={`/match/${activeMatchId}`} className={buttonVariants({ size: "lg" })}>
          <Swords /> Rejoindre le match
        </Link>
      </div>
    );
  }

  if (status.inQueue) {
    const waited = now - new Date(status.since).getTime();
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-6 text-center">
        <Loader2 className="size-8 animate-spin text-primary" />
        <div>
          <p className="font-medium">Recherche d&apos;un adversaire…</p>
          <p className="text-sm text-muted-foreground">
            {formatCountdown(waited)} · écart de cote accepté ±{ratingWindow(waited)}
          </p>
        </div>
        <Button variant="outline" onClick={leave} disabled={pending}>
          <X /> Annuler
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Button size="lg" className="w-full" onClick={join} disabled={!connected || pending}>
        <Swords /> Chercher un duel
      </Button>
      {!connected && (
        <p className="text-center text-xs text-muted-foreground">Connexion au serveur de jeu…</p>
      )}
    </div>
  );
}
