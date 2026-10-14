"use client";

import { JUDGE_EXTENSIONS_MIN, type MatchOutcome, type PublicMatch, type PublicPlayer, STARTING_LP } from "@ygo/shared";
import { Clock, Gavel, Loader2, Timer, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { MatchChat } from "@/components/match-chat";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { actionErrorMessage, formatCountdown, useServerClock, useSocket, useSocketEvent } from "@/lib/realtime";
import { useSpectatorFeeds } from "@/lib/spectate";
import { cn } from "@/lib/utils";
import { StreamVideo } from "../../../match/[id]/video-stage";

const STATUS_LABELS: Record<PublicMatch["status"], string> = {
  READY_CHECK: "En attente des joueurs",
  IN_PROGRESS: "Duel en cours",
  RESULT_ENTRY: "Saisie du résultat",
  AWAITING_CONFIRMATION: "Confirmation du résultat",
  DISPUTED: "Litige",
  COMPLETED: "Match terminé",
  CANCELLED: "Match annulé",
};

export function JudgeRoom({ matchId, userId, isAdmin }: { matchId: string; userId: string; isAdmin: boolean }) {
  const { socket, connected } = useSocket();
  const [match, setMatch] = useState<PublicMatch | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const now = useServerClock(offset);
  // Appelé avant la jonction à la salle : l'écoute des offres vidéo est en place quand les joueurs l'envoient.
  const feeds = useSpectatorFeeds({ socket, connected, matchId, enabled: true });

  useEffect(() => {
    if (!connected) return;
    socket.emit("match:join", { matchId }, (response) => {
      if (!response.ok) return setError(actionErrorMessage(response.error));
      setMatch(response.data);
      setOffset(new Date(response.data.serverNow).getTime() - Date.now());
    });
  }, [socket, connected, matchId]);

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

  if (error) return <p className="text-destructive">{error}</p>;
  if (!match) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Connexion au match…
      </div>
    );
  }

  const call = match.judgeCall;
  const canAct = isAdmin || (call?.status === "TAKEN" && call.judgeId === userId);
  const deadline = match.status === "IN_PROGRESS" ? match.endsAt : match.phaseDeadline;
  const remaining = deadline ? new Date(deadline).getTime() - now : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/judge" className="text-sm text-muted-foreground hover:text-foreground">
          ← Appels
        </Link>
        <div>
          <p className="text-sm text-muted-foreground">Arbitrage · {STATUS_LABELS[match.status]}</p>
          <h1 className="text-xl font-semibold">
            {match.players[0].username} <span className="text-muted-foreground">vs</span> {match.players[1].username}
          </h1>
        </div>
        {remaining !== null && (
          <div className="ml-auto flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-2xl tabular-nums">
            <Clock className="size-5" />
            {formatCountdown(remaining)}
            {match.extensionMs > 0 && <span className="text-sm text-primary">+{Math.round(match.extensionMs / 60_000)} min</span>}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-2">
          {match.players.map((player, slot) => (
            <PlayerFeed key={player.id} player={player} stream={feeds[player.id] ?? null} lp={match.live.lp[slot]} games={match.live.games[slot]} />
          ))}
        </div>
        <MatchChat socket={socket} connected={connected} matchId={matchId} userId={userId} judgeCall={call} />
      </div>

      <JudgeTools match={match} canAct={canAct} socket={socket} />
    </div>
  );
}

function PlayerFeed({ player, stream, lp, games }: { player: PublicPlayer; stream: MediaStream | null; lp: number; games: number }) {
  const [muted, setMuted] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="relative aspect-video overflow-hidden rounded-xl border bg-black">
        {stream ? (
          <StreamVideo stream={stream} muted={muted} onAutoplayBlocked={() => setMuted(true)} className="size-full object-contain" />
        ) : (
          <div className="flex size-full items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> En attente de la caméra…
          </div>
        )}
        <span className="absolute top-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-xs text-white">{player.username}</span>
        {stream && (
          <button
            type="button"
            className="absolute right-2 bottom-2 rounded bg-black/60 p-1 text-white"
            aria-label={muted ? `Activer le son de ${player.username}` : `Couper le son de ${player.username}`}
            onClick={() => setMuted((m) => !m)}
          >
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </button>
        )}
      </div>
      <div className="flex items-baseline justify-between rounded-lg border px-3 py-2">
        <span className="font-mono text-2xl font-bold tabular-nums" aria-label={`PV de ${player.username}`}>
          {lp.toLocaleString("fr-FR")}
        </span>
        <span className="text-sm text-muted-foreground">
          Manches : <strong className="text-foreground">{games}</strong>
        </span>
      </div>
    </div>
  );
}

function JudgeTools({ match, canAct, socket }: { match: PublicMatch; canAct: boolean; socket: ReturnType<typeof useSocket>["socket"] }) {
  const [pending, setPending] = useState(false);
  const [lp, setLp] = useState<[string, string]>([String(match.live.lp[0]), String(match.live.lp[1])]);
  const [games, setGames] = useState<[string, string]>([String(match.live.games[0]), String(match.live.games[1])]);
  const [a, b] = match.players.map((p) => p.username);
  const call = match.judgeCall;
  const playing = match.status === "IN_PROGRESS";
  const editable = playing || match.status === "RESULT_ENTRY";
  const decidable = editable || match.status === "AWAITING_CONFIRMATION";

  // Réaligne le formulaire de correction sur l'état réel quand il change.
  const liveKey = `${match.live.lp.join()}|${match.live.games.join()}`;
  const [syncedKey, setSyncedKey] = useState(liveKey);
  if (syncedKey !== liveKey) {
    setSyncedKey(liveKey);
    setLp([String(match.live.lp[0]), String(match.live.lp[1])]);
    setGames([String(match.live.games[0]), String(match.live.games[1])]);
  }

  async function run<T>(promise: Promise<{ ok: true; data: T } | { ok: false; error: Parameters<typeof actionErrorMessage>[0] }>, success: string) {
    setPending(true);
    const response = await promise;
    setPending(false);
    if (response.ok) toast.success(success);
    else toast.error(actionErrorMessage(response.error));
  }

  const confirmThen = (question: string, action: () => void) => () => {
    if (window.confirm(question)) action();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gavel className="size-4 text-primary" /> Outils du judge
        </CardTitle>
        <CardDescription>
          {canAct
            ? "Chaque action est annoncée dans le chat et tracée dans le journal du match."
            : call?.status === "OPEN"
              ? "Prenez l'appel pour pouvoir agir sur ce match."
              : "Vous observez ce match : seul le judge qui a pris l'appel peut agir."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-wrap gap-2">
          {call?.status === "OPEN" && (
            <Button disabled={pending} onClick={() => run(socket.emitWithAck("judge:take", { callId: call.id }), "Appel pris en charge.")}>
              Prendre l&apos;appel
            </Button>
          )}
          {call?.status === "TAKEN" && canAct && (
            <Button variant="outline" disabled={pending} onClick={() => run(socket.emitWithAck("judge:close", { callId: call.id }), "Appel clôturé.")}>
              Clôturer l&apos;appel
            </Button>
          )}
        </div>

        <fieldset disabled={!canAct || pending} className="flex flex-col gap-5 disabled:opacity-60">
          <section className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1 text-sm font-medium">
              <Timer className="size-4" /> Temps additionnel
            </span>
            {JUDGE_EXTENSIONS_MIN.map((minutes) => (
              <Button
                key={minutes}
                size="sm"
                variant="outline"
                disabled={!playing}
                onClick={() => run(socket.emitWithAck("judge:extend", { matchId: match.id, minutes }), `+${minutes} min accordée(s).`)}
              >
                +{minutes} min
              </Button>
            ))}
          </section>

          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(
                socket.emitWithAck("judge:set-live", {
                  matchId: match.id,
                  lp: [Number(lp[0]), Number(lp[1])],
                  games: [Number(games[0]), Number(games[1])],
                }),
                "Correction appliquée.",
              );
            }}
          >
            <span className="w-full text-sm font-medium">Corriger les PV et les manches</span>
            {[a, b].map((name, slot) => (
              <div key={name} className="flex items-end gap-2">
                <NumberField
                  label={`PV ${name}`}
                  value={lp[slot]}
                  max={999_999}
                  onChange={(v) => setLp((cur) => (slot === 0 ? [v, cur[1]] : [cur[0], v]))}
                />
                <NumberField
                  label={`Manches ${name}`}
                  value={games[slot]}
                  max={2}
                  onChange={(v) => setGames((cur) => (slot === 0 ? [v, cur[1]] : [cur[0], v]))}
                />
              </div>
            ))}
            <Button type="submit" size="sm" disabled={!editable}>
              Appliquer
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!editable}
              onClick={() => {
                setLp([String(STARTING_LP), String(STARTING_LP)]);
              }}
            >
              PV à {STARTING_LP}
            </Button>
          </form>

          <section className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Perte de manche</span>
            {[a, b].map((name, slot) => (
              <Button
                key={name}
                size="sm"
                variant="outline"
                disabled={!editable}
                onClick={confirmThen(`Infliger une perte de manche à ${name} ?`, () =>
                  run(socket.emitWithAck("judge:game-loss", { matchId: match.id, slot: slot as 0 | 1 }), `Perte de manche pour ${name}.`),
                )}
              >
                {name}
              </Button>
            ))}
          </section>

          <section className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Décision sur le match</span>
            {(
              [
                ["P1_WIN", `Victoire de ${a}`],
                ["P2_WIN", `Victoire de ${b}`],
                ["DOUBLE_LOSS", "Défaite des deux"],
              ] as [MatchOutcome, string][]
            ).map(([outcome, label]) => (
              <Button
                key={outcome}
                size="sm"
                variant={outcome === "DOUBLE_LOSS" ? "secondary" : "destructive"}
                disabled={!decidable}
                onClick={confirmThen(`${label} : le match se termine et les cotes sont mises à jour. Confirmer ?`, () =>
                  run(socket.emitWithAck("judge:decide", { matchId: match.id, outcome }), "Décision enregistrée."),
                )}
              >
                {label}
              </Button>
            ))}
          </section>
        </fieldset>
      </CardContent>
    </Card>
  );
}

function NumberField({ label, value, max, onChange }: { label: string; value: string; max: number; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <input
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, String(max).length))}
        className={cn("h-8 w-24 rounded-md border bg-background px-2 font-mono text-sm text-foreground")}
      />
    </label>
  );
}
