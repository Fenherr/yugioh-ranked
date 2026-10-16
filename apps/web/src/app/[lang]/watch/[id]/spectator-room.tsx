"use client";

import { type MatchOutcome, MAX_SPECTATORS, type PublicMatch } from "@ygo/shared";
import { Clock, Eye, Loader2, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PlayerFeed } from "@/components/player-feed";
import { SpectatorChat } from "@/components/spectator-chat";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useT } from "@/i18n/client";
import { actionErrorMessage, formatCountdown, useServerClock, useSocket, useSocketEvent } from "@/lib/realtime";
import { useSpectatorFeeds } from "@/lib/spectate";

function outcomeLabel(t: ReturnType<typeof useT>, match: PublicMatch, outcome: MatchOutcome | null) {
  if (outcome === "P1_WIN") return t("watch.winOf", { name: match.players[0].username });
  if (outcome === "P2_WIN") return t("watch.winOf", { name: match.players[1].username });
  if (outcome === "DOUBLE_LOSS") return t("match.result.doubleLoss");
  return null;
}

export function SpectatorRoom({ matchId, userId }: { matchId: string; userId: string }) {
  const t = useT();
  const { socket, connected } = useSocket();
  const [match, setMatch] = useState<PublicMatch | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [spectators, setSpectators] = useState(0);
  // Incrémenté à chaque entrée dans la salle (reconnexion comprise) : le chat redemande alors son historique.
  const [joins, setJoins] = useState(0);
  const now = useServerClock(offset);
  // Appelé avant la jonction à la salle : l'écoute des offres vidéo des joueurs est déjà en place.
  const feeds = useSpectatorFeeds({ socket, connected, matchId, enabled: true });

  useEffect(() => {
    if (!connected) return;
    socket.emit("match:join", { matchId }, (response) => {
      if (!response.ok) return setError(actionErrorMessage(response.error));
      setMatch(response.data);
      setJoins((n) => n + 1);
      setOffset(new Date(response.data.serverNow).getTime() - Date.now());
    });
  }, [socket, connected, matchId]);
  // Quitter la page libère la place de spectateur (et la vidéo envoyée par les joueurs).
  useEffect(() => () => void socket.emit("match:leave", { matchId }), [socket, matchId]);

  useSocketEvent(
    "match:state",
    useCallback(
      (state: PublicMatch) => {
        if (state.id !== matchId) return;
        setMatch(state);
        setOffset(new Date(state.serverNow).getTime() - Date.now());
      },
      [matchId],
    ),
  );
  useSocketEvent(
    "match:spectators",
    useCallback((p: { matchId: string; count: number }) => p.matchId === matchId && setSpectators(p.count), [matchId]),
  );

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("watch.cannotWatch")}</CardTitle>
          <CardDescription>{error}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/watch" className={buttonVariants({ variant: "outline" })}>
            {t("watch.others")}
          </Link>
        </CardContent>
      </Card>
    );
  }
  if (!match) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> {t("match.connecting")}
      </div>
    );
  }

  const deadline = match.status === "IN_PROGRESS" ? match.endsAt : match.status === "READY_CHECK" ? match.readyDeadline : match.phaseDeadline;
  const remaining = deadline && !["COMPLETED", "CANCELLED", "DISPUTED"].includes(match.status) ? new Date(deadline).getTime() - now : null;
  const result = outcomeLabel(t, match, match.outcome);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/watch" className="text-sm text-muted-foreground hover:text-foreground">
          ← {t("nav.live")}
        </Link>
        <div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Eye className="size-4 text-primary" /> {t("watch.spectator")} · {t(`watch.status.${match.status}`)}
            {!match.ranked && ` · ${t("watch.unranked")}`}
          </p>
          <h1 className="text-xl font-semibold">
            {match.players[0].username} <span className="font-mono text-primary">{match.live.games[0]} – {match.live.games[1]}</span>{" "}
            {match.players[1].username}
          </h1>
        </div>
        <span className="flex items-center gap-1 text-sm text-muted-foreground" title={t("watch.spectatorsTitle")}>
          <Users className="size-4" /> {spectators}/{MAX_SPECTATORS}
        </span>
        {remaining !== null && (
          <div className="ml-auto flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-2xl tabular-nums">
            <Clock className="size-5" />
            {formatCountdown(remaining)}
            {match.extensionMs > 0 && match.status === "IN_PROGRESS" && (
              <span className="text-sm text-primary">+{Math.round(match.extensionMs / 60_000)} min</span>
            )}
          </div>
        )}
      </div>

      {(match.status === "COMPLETED" || match.status === "CANCELLED") && (
        <Card>
          <CardHeader>
            <CardTitle>{result ?? t("match.phase.CANCELLED")}</CardTitle>
            <CardDescription>
              {match.declaration?.score && match.outcome !== "DOUBLE_LOSS" ? `${t("match.result.score", { score: match.declaration.score })}. ` : ""}
              {t("watch.thanks")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/watch" className={buttonVariants({ variant: "outline" })}>
              {t("watch.others")}
            </Link>
          </CardContent>
        </Card>
      )}

      {!["COMPLETED", "CANCELLED"].includes(match.status) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {match.players.map((player, slot) => (
            <PlayerFeed key={player.id} player={player} stream={feeds[player.id] ?? null} lp={match.live.lp[slot]} games={match.live.games[slot]} />
          ))}
        </div>
      )}

      <SpectatorChat socket={socket} connected={connected} matchId={matchId} userId={userId} joins={joins} />
    </div>
  );
}
