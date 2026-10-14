"use client";

import { type LiveMatchSummary, MAX_SPECTATORS } from "@ygo/shared";
import { Eye, Loader2, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { useServerClock, useSocket } from "@/lib/realtime";
import { cn } from "@/lib/utils";

const REFRESH_MS = 10_000;

const STATUS: Record<string, string> = {
  READY_CHECK: "Préparation",
  IN_PROGRESS: "En cours",
  RESULT_ENTRY: "Saisie du résultat",
  AWAITING_CONFIRMATION: "Confirmation",
};

export function WatchList() {
  const { socket, connected } = useSocket();
  const [matches, setMatches] = useState<LiveMatchSummary[] | null>(null);
  const now = useServerClock(0);

  useEffect(() => {
    if (!connected) return;
    const load = () =>
      socket.emit("watch:list", (response) => {
        if (response.ok) setMatches(response.data);
      });
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => clearInterval(id);
  }, [socket, connected]);

  if (!matches) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Chargement…
      </div>
    );
  }
  if (matches.length === 0) {
    return <p className="rounded-xl border p-10 text-center text-sm text-muted-foreground">Aucun match en direct pour l&apos;instant.</p>;
  }

  return (
    <ul className="flex flex-col gap-3">
      {matches.map((match) => {
        const elapsed = match.startedAt ? Math.max(0, Math.floor((now - new Date(match.startedAt).getTime()) / 60_000)) : null;
        return (
          <li key={match.id} className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {match.players[0].username} <span className="font-mono text-primary">{match.games[0]} – {match.games[1]}</span>{" "}
                {match.players[1].username}
              </p>
              <p className="text-xs text-muted-foreground">
                Cotes {match.players[0].rating} / {match.players[1].rating} · {STATUS[match.status] ?? match.status}
                {elapsed !== null && ` · ${elapsed} min`}
              </p>
            </div>
            <span className="flex items-center gap-1 text-xs text-muted-foreground" title="Spectateurs">
              <Users className="size-3.5" /> {match.spectators}/{MAX_SPECTATORS}
            </span>
            {match.full ? (
              <span className="text-xs text-muted-foreground">Complet</span>
            ) : (
              <Link href={`/watch/${match.id}`} className={cn(buttonVariants({ size: "sm" }))}>
                <Eye /> Regarder
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
