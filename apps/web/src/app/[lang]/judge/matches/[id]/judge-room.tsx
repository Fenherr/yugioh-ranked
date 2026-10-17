"use client";

import { type AnyMatch, JUDGE_EXTENSIONS_MIN, type MatchOutcome, type PublicMatch, startingLpOf } from "@ygo/shared";
import { Clock, Gavel, Loader2, Mic, MicOff, Timer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { MatchChat } from "@/components/match-chat";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useT } from "@/i18n/client";
import { formatLabel } from "@/lib/format-label";
import { actionErrorMessage, formatCountdown, useServerClock, useSocket, useSocketEvent } from "@/lib/realtime";
import { useSpectatorFeeds } from "@/lib/spectate";
import { cn } from "@/lib/utils";
import { PlayerFeed } from "@/components/player-feed";
import { SeatSummary } from "@/components/commander/counters";
import { CommanderJudgeTools } from "./commander-tools";

export function JudgeRoom({ matchId, userId, isAdmin }: { matchId: string; userId: string; isAdmin: boolean }) {
  const t = useT();
  const { socket, connected } = useSocket();
  const [match, setMatch] = useState<AnyMatch | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const now = useServerClock(offset);
  const router = useRouter();
  const mic = useJudgeMic();
  // Appelé avant la jonction à la salle : l'écoute des offres vidéo est en place quand les joueurs l'envoient.
  const feeds = useSpectatorFeeds({ socket, connected, matchId, enabled: true, micTrack: mic.track });

  useEffect(() => {
    if (!connected) return;
    socket.emit("match:join", { matchId }, (response) => {
      if (!response.ok) return setError(actionErrorMessage(response.error));
      setMatch(response.data);
      setOffset(new Date(response.data.serverNow).getTime() - Date.now());
    });
  }, [socket, connected, matchId]);
  // En quittant la page, on quitte la salle (sinon les joueurs continueraient d'envoyer leur vidéo).
  useEffect(() => () => void socket.emit("match:leave", { matchId }), [socket, matchId]);

  useSocketEvent(
    "match:state",
    useCallback(
      (state: AnyMatch) => {
        if (state.id !== matchId) return;
        setMatch(state);
        setOffset(new Date(state.serverNow).getTime() - Date.now());
      },
      [matchId],
    ),
  );

  // Fin de l'appel pris par ce judge (clôture, ou match terminé) : retour au tableau des appels.
  const call = match?.judgeCall ?? null;
  const mine = call?.status === "TAKEN" && call.judgeId === userId;
  const wasMine = useRef(false);
  useEffect(() => {
    if (wasMine.current && !mine) {
      toast.info(t("judge.room.callEnded"));
      router.push("/judge");
    }
    wasMine.current = mine;
  }, [mine, router, t]);

  if (error) return <p className="text-destructive">{error}</p>;
  if (!match) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> {t("match.connecting")}
      </div>
    );
  }

  const canAct = isAdmin || mine;
  const deadline = match.status === "IN_PROGRESS" ? (match.format !== "MTG_COMMANDER" ? match.endsAt : null) : match.phaseDeadline;
  const remaining = deadline ? new Date(deadline).getTime() - now : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/judge" className="text-sm text-muted-foreground hover:text-foreground">
          ← {t("judge.calls")}
        </Link>
        <div>
          <p className="text-sm text-muted-foreground">
            {t("judge.room.metaTitle")} · {formatLabel(t, match.format)} · {t(`match.phase.${match.status}`)}
          </p>
          <h1 className="text-xl font-semibold">{match.players.map((p) => p.username).join(" vs ")}</h1>
        </div>
        {remaining !== null && (
          <div className="ml-auto flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-2xl tabular-nums">
            <Clock className="size-5" />
            {formatCountdown(remaining)}
            {match.format !== "MTG_COMMANDER" && match.extensionMs > 0 && <span className="text-sm text-primary">+{Math.round(match.extensionMs / 60_000)} min</span>}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-2">
          {match.format === "MTG_COMMANDER"
            ? match.players.map((player, seat) => (
                <PlayerFeed key={player.id} player={player} stream={feeds[player.id] ?? null}>
                  <SeatSummary live={match.live} seat={seat} players={match.players} compact className="rounded-lg border px-3 py-2" />
                </PlayerFeed>
              ))
            : match.players.map((player, slot) => (
                <PlayerFeed key={player.id} player={player} stream={feeds[player.id] ?? null} lp={match.live.lp[slot]} games={match.live.games[slot]} />
              ))}
        </div>
        <div className="flex flex-col gap-4">
          {canAct && <MicControl mic={mic} />}
          <MatchChat socket={socket} connected={connected} matchId={matchId} userId={userId} judgeCall={call} />
        </div>
      </div>

      {match.format === "MTG_COMMANDER" ? (
        <CommanderJudgeTools match={match} canAct={canAct} socket={socket} header={<CallButtons match={match} canAct={canAct} socket={socket} />} />
      ) : (
        <JudgeTools match={match} canAct={canAct} socket={socket} />
      )}
    </div>
  );
}

type JudgeMic = ReturnType<typeof useJudgeMic>;

/** Micro du judge : demandé au premier clic, coupé ou rétabli ensuite (la piste reste branchée, seulement muette). */
function useJudgeMic() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState(false);
  const track = stream?.getAudioTracks()[0] ?? null;

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  async function enable() {
    try {
      setError(false);
      setStream(await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }));
      setMuted(false);
    } catch {
      setError(true);
    }
  }
  function toggle() {
    const next = !muted;
    for (const audio of stream?.getAudioTracks() ?? []) audio.enabled = !next;
    setMuted(next);
  }
  return { track, muted, error, enable, toggle };
}

function MicControl({ mic }: { mic: JudgeMic }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card p-3">
      {mic.track ? (
        <Button variant={mic.muted ? "destructive" : "default"} onClick={mic.toggle}>
          {mic.muted ? <MicOff /> : <Mic />} {mic.muted ? t("judge.room.micUnmute") : t("judge.room.micMute")}
        </Button>
      ) : (
        <Button onClick={() => void mic.enable()}>
          <Mic /> {t("judge.room.micOn")}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        {mic.error ? t("judge.room.micError") : mic.track && !mic.muted ? t("judge.room.micLive") : t("judge.room.micText")}
      </p>
    </div>
  );
}

/** Prise en charge et clôture de l'appel en cours (communes aux deux jeux). */
function CallButtons({ match, canAct, socket }: { match: AnyMatch; canAct: boolean; socket: ReturnType<typeof useSocket>["socket"] }) {
  const t = useT();
  const [pending, setPending] = useState(false);
  const call = match.judgeCall;
  async function run(promise: Promise<{ ok: boolean; error?: Parameters<typeof actionErrorMessage>[0] }>, success: string) {
    setPending(true);
    const response = await promise;
    setPending(false);
    if (response.ok) toast.success(success);
    else toast.error(actionErrorMessage(response.error!));
  }
  return (
    <div className="flex flex-wrap gap-2">
      {call?.status === "OPEN" && (
        <Button disabled={pending} onClick={() => run(socket.emitWithAck("judge:take", { callId: call.id }), t("judge.room.taken"))}>
          {t("judge.take")}
        </Button>
      )}
      {call?.status === "TAKEN" && canAct && (
        <Button variant="outline" disabled={pending} onClick={() => run(socket.emitWithAck("judge:close", { callId: call.id }), t("judge.room.closed"))}>
          {t("judge.room.close")}
        </Button>
      )}
    </div>
  );
}

function JudgeTools({ match, canAct, socket }: { match: PublicMatch; canAct: boolean; socket: ReturnType<typeof useSocket>["socket"] }) {
  const t = useT();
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

  async function run<D>(promise: Promise<{ ok: true; data: D } | { ok: false; error: Parameters<typeof actionErrorMessage>[0] }>, success: string) {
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
          <Gavel className="size-4 text-primary" /> {t("judge.room.tools")}
        </CardTitle>
        <CardDescription>
          {canAct ? t("judge.room.canAct") : call?.status === "OPEN" ? t("judge.room.takeFirst") : t("judge.room.observing")}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-wrap gap-2">
          {call?.status === "OPEN" && (
            <Button disabled={pending} onClick={() => run(socket.emitWithAck("judge:take", { callId: call.id }), t("judge.room.taken"))}>
              {t("judge.take")}
            </Button>
          )}
          {call?.status === "TAKEN" && canAct && (
            <Button variant="outline" disabled={pending} onClick={() => run(socket.emitWithAck("judge:close", { callId: call.id }), t("judge.room.closed"))}>
              {t("judge.room.close")}
            </Button>
          )}
        </div>

        <fieldset disabled={!canAct || pending} className="flex flex-col gap-5 disabled:opacity-60">
          <section className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1 text-sm font-medium">
              <Timer className="size-4" /> {t("judge.room.extension")}
            </span>
            {JUDGE_EXTENSIONS_MIN.map((minutes) => (
              <Button
                key={minutes}
                size="sm"
                variant="outline"
                disabled={!playing}
                onClick={() => run(socket.emitWithAck("judge:extend", { matchId: match.id, minutes }), t("judge.room.extended", { count: minutes }))}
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
                t("judge.room.corrected"),
              );
            }}
          >
            <span className="w-full text-sm font-medium">{t("judge.room.correct")}</span>
            {[a, b].map((name, slot) => (
              <div key={name} className="flex items-end gap-2">
                <NumberField
                  label={t("judge.room.lpOf", { name })}
                  value={lp[slot]}
                  max={999_999}
                  onChange={(v) => setLp((cur) => (slot === 0 ? [v, cur[1]] : [cur[0], v]))}
                />
                <NumberField
                  label={t("judge.room.gamesOf", { name })}
                  value={games[slot]}
                  max={2}
                  onChange={(v) => setGames((cur) => (slot === 0 ? [v, cur[1]] : [cur[0], v]))}
                />
              </div>
            ))}
            <Button type="submit" size="sm" disabled={!editable}>
              {t("judge.room.apply")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!editable}
              onClick={() => {
                setLp([String(startingLpOf(match.live)), String(startingLpOf(match.live))]);
              }}
            >
              {t("judge.room.resetLp", { lp: startingLpOf(match.live) })}
            </Button>
          </form>

          <section className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{t("judge.room.gameLoss")}</span>
            {[a, b].map((name, slot) => (
              <Button
                key={name}
                size="sm"
                variant="outline"
                disabled={!editable}
                onClick={confirmThen(t("judge.room.gameLossConfirm", { name }), () =>
                  run(socket.emitWithAck("judge:game-loss", { matchId: match.id, slot: slot as 0 | 1 }), t("judge.room.gameLossDone", { name })),
                )}
              >
                {name}
              </Button>
            ))}
          </section>

          <section className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{t("judge.room.decision")}</span>
            {(
              [
                ["P1_WIN", t("watch.winOf", { name: a })],
                ["P2_WIN", t("watch.winOf", { name: b })],
                ["DOUBLE_LOSS", t("results.DOUBLE_LOSS")],
              ] as [MatchOutcome, string][]
            ).map(([outcome, label]) => (
              <Button
                key={outcome}
                size="sm"
                variant={outcome === "DOUBLE_LOSS" ? "secondary" : "destructive"}
                disabled={!decidable}
                onClick={confirmThen(t("judge.room.decisionConfirm", { label }), () =>
                  run(socket.emitWithAck("judge:decide", { matchId: match.id, outcome }), t("judge.room.decided")),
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
