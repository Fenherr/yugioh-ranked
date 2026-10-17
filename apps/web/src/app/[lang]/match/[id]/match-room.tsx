"use client";

import {
  type ActionError,
  type AnyMatch,
  type ClientToServerEvents,
  type LiveCommand,
  liveWinner,
  type MatchOutcome,
  type PublicMatch,
  type PublicPlayer,
  type Score,
  type Slot,
} from "@ygo/shared";
import { Check, Clock, Eye, Flag, Gavel, Hourglass, Loader2, ThumbsDown, ThumbsUp, Trophy } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { JudgeVoices } from "@/components/judge-voice";
import { MatchChat } from "@/components/match-chat";
import { useT } from "@/i18n/client";
import { useLocalMedia } from "@/lib/media";
import { usePeerConnection } from "@/lib/peer";
import { useSpectatorUplink } from "@/lib/spectate";
import { actionErrorMessage, formatCountdown, useServerClock, useSocket, useSocketEvent } from "@/lib/realtime";
import { formatLabel } from "@/lib/format-label";
import { cn } from "@/lib/utils";
import { CommanderRoom } from "./commander-room";
import { DeclareDialog } from "./declare-dialog";
import { FullscreenLp, MyLp, OpponentLp, ScoreBar } from "./lp-panel";
import { LocalPreview, RemoteVideo } from "./video-stage";

export type MatchEvent = Exclude<
  keyof ClientToServerEvents,
  "session:get" | "queue:join" | "queue:leave" | "match:join" | "live:action" | "rtc:ice-servers" | "rtc:signal"
>;

/** Phases pendant lesquelles caméras et micros restent actifs. */
export const MEDIA_STATUSES: PublicMatch["status"][] = ["READY_CHECK", "IN_PROGRESS", "RESULT_ENTRY", "AWAITING_CONFIRMATION"];

type T = ReturnType<typeof useT>;

export type MatchAct = (event: MatchEvent, extra?: Record<string, unknown>) => Promise<boolean>;

/**
 * Salle d'un match : rejoint la salle, suit l'état diffusé par le serveur, puis affiche la salle du jeu
 * (duel Yu-Gi-Oh! ou partie de Commander).
 * `equalCameras` : réglage du joueur, sa caméra affichée à la même taille que celle des adversaires.
 */
export function MatchRoom({ matchId, userId, equalCameras = false }: { matchId: string; userId: string; equalCameras?: boolean }) {
  const t = useT();
  const { socket, connected } = useSocket();
  const [match, setMatch] = useState<AnyMatch | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<ActionError | null>(null);
  const [pending, setPending] = useState(false);
  const now = useServerClock(offset);

  // (Re)joint la salle à chaque connexion : l'état complet est renvoyé par le serveur.
  useEffect(() => {
    if (!connected) return;
    socket.emit("match:join", { matchId }, (response) => {
      if (!response.ok) return setError(response.error);
      setMatch(response.data);
      setOffset(new Date(response.data.serverNow).getTime() - Date.now());
    });
  }, [socket, connected, matchId]);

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

  const act: MatchAct = useCallback(
    async (event, extra = {}) => {
      setPending(true);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- payload validé par le serveur
      const response = await (socket.emitWithAck as any)(event, { matchId, ...extra });
      setPending(false);
      if (!response.ok) toast.error(actionErrorMessage(response.error));
      return response.ok as boolean;
    },
    [socket, matchId],
  );

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("match.unavailable")}</CardTitle>
          <CardDescription>{actionErrorMessage(error)}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/play" className={buttonVariants()}>
            {t("common.back")}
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

  const props = { userId, act, pending, now, equalCameras };
  if (match.format === "MTG_COMMANDER") return <CommanderRoom match={match} {...props} />;
  return <YugiohRoom match={match} {...props} />;
}

type RoomProps = { userId: string; act: MatchAct; pending: boolean; now: number; equalCameras: boolean };

function YugiohRoom({ match, userId, act, pending, now, equalCameras }: RoomProps & { match: PublicMatch }) {
  const t = useT();
  const { socket, connected } = useSocket();
  const matchId = match.id;

  const sendLive = useCallback(
    async (command: LiveCommand) => {
      const response = await socket.emitWithAck("live:action", { matchId, command });
      if (!response.ok) toast.error(actionErrorMessage(response.error));
      return response.ok;
    },
    [socket, matchId],
  );

  const mySlot: Slot = match.players[1].id === userId ? 1 : 0;
  const opponentId = match.players[mySlot === 0 ? 1 : 0].id;
  const mediaActive = MEDIA_STATUSES.includes(match.status);
  const media = useLocalMedia(mediaActive);
  const peer = usePeerConnection({
    socket,
    connected,
    matchId,
    opponentId,
    polite: mySlot === 1,
    localStream: media.stream,
    micMuted: media.micMuted,
    enabled: mediaActive,
  });

  // Les judges présents dans la salle reçoivent aussi la caméra et le micro du joueur.
  const uplink = useSpectatorUplink({ socket, connected, matchId, localStream: media.stream, enabled: mediaActive });
  // Ouvert / replié : conservé ici car le chat change de place à la fin du match.
  const [chatOpen, setChatOpen] = useState(false);
  useMicShortcut(media.toggleMic);
  useRejoinWhenListening(matchId);

  const me = match.players.find((p) => p.id === userId)!;
  const opponent = match.players.find((p) => p.id !== userId)!;
  const deadline =
    match.status === "READY_CHECK"
      ? match.readyDeadline
      : match.status === "IN_PROGRESS"
        ? match.endsAt
        : match.status === "RESULT_ENTRY" || match.status === "AWAITING_CONFIRMATION"
          ? match.phaseDeadline
          : null;
  const remaining = deadline ? new Date(deadline).getTime() - now : null;

  const remoteVideo = (
    <RemoteVideo
      stream={peer.remoteStream}
      status={peer.status}
      present={peer.opponentPresent}
      remoteMedia={peer.remoteMedia}
      opponentName={opponent.username}
      fullscreenOverlay={
        match.status !== "READY_CHECK" && (
          <FullscreenLp
            format={match.format}
            live={match.live}
            mySlot={mySlot}
            send={sendLive}
            disabled={match.status !== "IN_PROGRESS"}
            myName={me.username}
            opponentName={opponent.username}
            clock={remaining !== null ? formatCountdown(remaining) : null}
          />
        )
      }
    />
  );
  const playerCards = (
    // Sur mobile, pendant le duel, le bandeau de score suffit à identifier les joueurs.
    <div className={cn("flex flex-col gap-4", match.status !== "READY_CHECK" && "max-lg:hidden")}>
      <PlayerCard player={me} label={t("match.you")} showReady={match.status === "READY_CHECK"} />
      <PlayerCard player={opponent} label={t("match.opponent")} showReady={match.status === "READY_CHECK"} />
    </div>
  );
  const chat = (
    <MatchChat
      socket={socket}
      connected={connected}
      matchId={matchId}
      userId={userId}
      judgeCall={match.judgeCall}
      canCall={!["COMPLETED", "CANCELLED"].includes(match.status)}
      watchingJudges={uplink.watchingJudges}
      collapsible
      open={chatOpen}
      onOpenChange={setChatOpen}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <JudgeVoices streams={uplink.judgeVoices} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            {formatLabel(t, match.format)} · {match.ranked ? t("match.ranked") : t("match.unranked")} · {t("match.format")}
            {uplink.spectators > 0 && (
              <span className="flex items-center gap-1 text-primary" title={t("match.spectatorsTitle")}>
                <Eye className="size-3.5" /> {t("match.spectators", { count: uplink.spectators })}
              </span>
            )}
          </p>
          <h1 className="text-2xl font-semibold">{t(`match.phase.${match.status}`)}</h1>
        </div>
        {remaining !== null && (
          <div
            className={cn(
              "flex items-center gap-2 rounded-lg border px-4 py-2 font-mono text-3xl tabular-nums",
              remaining < 60_000 && "border-destructive/50 text-destructive",
              remaining >= 60_000 && remaining < 5 * 60_000 && match.status === "IN_PROGRESS" && "border-primary/50 text-primary",
            )}
          >
            <Clock className="size-6" />
            {formatCountdown(remaining)}
            {match.extensionMs > 0 && match.status === "IN_PROGRESS" && (
              <span className="text-sm text-primary" title={t("match.extensionTitle")}>
                +{Math.round(match.extensionMs / 60_000)} min
              </span>
            )}
          </div>
        )}
      </div>

      {mediaActive && equalCameras ? (
        // Réglage « caméras de même taille » : les deux vidéos côte à côte, le reste en dessous.
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {remoteVideo}
            <LocalPreview media={media} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {playerCards}
            {chat}
          </div>
        </>
      ) : mediaActive ? (
        <div className="grid gap-4 lg:grid-cols-3 2xl:grid-cols-4">
          <div className="lg:col-span-2 2xl:col-span-3">{remoteVideo}</div>
          <div className="flex flex-col gap-4">
            <LocalPreview media={media} />
            {playerCards}
            {chat}
          </div>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <PlayerCard player={me} label={t("match.you")} showReady={false} />
            <PlayerCard player={opponent} label={t("match.opponent")} showReady={false} />
          </div>
          {chat}
        </>
      )}

      {match.status !== "READY_CHECK" && match.status !== "CANCELLED" && (
        <div className="flex flex-col gap-4">
          <ScoreBar live={match.live} mySlot={mySlot} myName={me.username} opponentName={opponent.username} />
          <div className="grid gap-4 md:grid-cols-2">
            <MyLp live={match.live} slot={mySlot} send={sendLive} disabled={match.status !== "IN_PROGRESS"} format={match.format} />
            <OpponentLp live={match.live} slot={mySlot === 0 ? 1 : 0} name={opponent.username} />
          </div>
        </div>
      )}

      {!connected && (
        <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {t("match.reconnecting")}
        </p>
      )}

      <PhasePanel
        match={match}
        me={me}
        opponent={opponent}
        act={act}
        pending={pending}
        cameraReady={media.stream !== null}
        suggestedScore={suggestedScore(match, mySlot)}
      />
    </div>
  );
}

/**
 * À appeler en dernier dans la salle d'un jeu : rejoint la salle une fois les écoutes vidéo en place.
 * La salle a déjà été rejointe pour charger le match, mais la liste des personnes présentes, envoyée à ce
 * moment-là, est arrivée avant que les connexions vidéo n'écoutent : le serveur la renvoie (sans effet de bord).
 */
export function useRejoinWhenListening(matchId: string) {
  const { socket, connected } = useSocket();
  useEffect(() => {
    if (connected) socket.emit("match:join", { matchId }, () => {});
  }, [socket, connected, matchId]);
}

/** Raccourci clavier M : couper / rétablir le micro (hors saisie de texte). */
export function useMicShortcut(toggleMic: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select") || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "m" || event.key === "M") toggleMic();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleMic]);
}

export function PlayerCard({ player, label, showReady }: { player: PublicPlayer; label: string; showReady: boolean }) {
  const t = useT();
  return (
    <Card size="sm">
      <CardContent className="flex items-center justify-between">
        <div>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-lg font-semibold">{player.username}</p>
          <p className="text-sm text-muted-foreground tabular-nums">{t("match.rating", { rating: player.rating })}</p>
        </div>
        {showReady &&
          (player.ready ? (
            <Badge className="gap-1">
              <Check className="size-3" /> {t("match.ready")}
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1">
              <Hourglass className="size-3" /> {t("match.waiting")}
            </Badge>
          ))}
      </CardContent>
    </Card>
  );
}

type PanelProps = {
  match: PublicMatch;
  me: PublicPlayer;
  opponent: PublicPlayer;
  act: (event: MatchEvent, extra?: Record<string, unknown>) => Promise<boolean>;
  pending: boolean;
  cameraReady: boolean;
  /** Score du Bo3 si les PV saisis en jeu désignent le joueur comme vainqueur. */
  suggestedScore: Score | null;
};

/** « 2-0 » / « 2-1 » si le score saisi en jeu fait de ce joueur le vainqueur du Bo3. */
function suggestedScore(match: PublicMatch, mySlot: Slot): Score | null {
  if (liveWinner(match.live) !== mySlot) return null;
  return match.live.games[mySlot === 0 ? 1 : 0] === 0 ? "2-0" : "2-1";
}

function PhasePanel({ match, me, opponent, act, pending, cameraReady, suggestedScore }: PanelProps) {
  const t = useT();
  switch (match.status) {
    case "READY_CHECK":
      return (
        <Panel
          title={me.ready ? t("match.readyCheck.waitingOpponent") : t("match.readyCheck.title")}
          text={t("match.readyCheck.text")}
        >
          <Button size="lg" disabled={me.ready || pending || !cameraReady} onClick={() => act("match:ready")}>
            <Check /> {me.ready ? t("match.readyCheck.youAreReady") : t("match.readyCheck.imReady")}
          </Button>
          {!cameraReady && <p className="text-sm text-muted-foreground">{t("match.readyCheck.cameraNeeded")}</p>}
        </Panel>
      );

    case "IN_PROGRESS":
      return (
        <Panel
          title={suggestedScore ? t("match.inProgress.youWin", { score: suggestedScore }) : t("match.inProgress.title")}
          text={suggestedScore ? t("match.inProgress.declareNow") : t("match.inProgress.text")}
        >
          <DeclareDialog
            me={me}
            opponent={opponent}
            mode="WIN"
            defaultScore={suggestedScore}
            onSubmit={(p) => act("match:declare", p)}
            disabled={pending}
          />
          <ConfirmButton
            variant="outline"
            icon={<Flag />}
            label={t("match.inProgress.finish")}
            confirmText={t("match.inProgress.finishConfirm")}
            onConfirm={() => act("match:finish")}
            disabled={pending}
          />
          <ConfirmButton
            variant="destructive"
            icon={<ThumbsDown />}
            label={t("match.concede")}
            confirmText={t("match.concedeConfirm")}
            onConfirm={() => act("match:concede")}
            disabled={pending}
          />
        </Panel>
      );

    case "RESULT_ENTRY":
      return (
        <Panel
          title={match.timeExpired ? t("match.resultEntry.timeUp") : t("match.resultEntry.title")}
          text={match.timeExpired ? t("match.resultEntry.timeUpText") : t("match.resultEntry.text")}
        >
          <DeclareDialog
            me={me}
            opponent={opponent}
            mode="WIN"
            defaultScore={suggestedScore}
            onSubmit={(p) => act("match:declare", p)}
            disabled={pending}
          />
          {match.timeExpired && (
            <DeclareDialog
              me={me}
              opponent={opponent}
              mode="NO_WINNER"
              onSubmit={(p) => act("match:declare", p)}
              disabled={pending}
            />
          )}
          <ConfirmButton
            variant="destructive"
            icon={<ThumbsDown />}
            label={t("match.concede")}
            confirmText={t("match.concedeConfirm")}
            onConfirm={() => act("match:concede")}
            disabled={pending}
          />
        </Panel>
      );

    case "AWAITING_CONFIRMATION": {
      const declaration = match.declaration!;
      const summary = describeDeclaration(t, match, me);
      if (declaration.byId === me.id) {
        return (
          <Panel
            title={t("match.confirmation.waiting")}
            text={t("match.confirmation.waitingText", { summary })}
          />
        );
      }
      return (
        <Panel
          title={t("match.confirmation.declared", { name: opponent.username })}
          text={t("match.confirmation.declaredText", { summary })}
        >
          <Button size="lg" onClick={() => act("match:confirm")} disabled={pending}>
            <ThumbsUp /> {t("match.confirmation.confirm")}
          </Button>
          <ConfirmButton
            variant="destructive"
            icon={<Gavel />}
            label={t("match.confirmation.dispute")}
            confirmText={t("match.confirmation.disputeConfirm")}
            onConfirm={() => act("match:dispute")}
            disabled={pending}
          />
        </Panel>
      );
    }

    case "DISPUTED":
      return (
        <Panel
          title={t("match.disputed.title")}
          text={t("match.disputed.text", { summary: describeDeclaration(t, match, me) })}
        >
          <BackButton />
        </Panel>
      );

    case "COMPLETED":
      return <ResultPanel match={match} me={me} />;

    case "CANCELLED":
      return (
        <Panel
          title={t("match.phase.CANCELLED")}
          text={t(`match.cancelled.${match.cancelReason ?? "ADMIN"}`)}
        >
          <BackButton />
        </Panel>
      );
  }
}

function ResultPanel({ match, me }: { match: PublicMatch; me: PublicPlayer }) {
  const t = useT();
  const won = winnerId(match.players, match.outcome) === me.id;
  const change = match.ratingChanges.find((c) => c.userId === me.id);
  const delta = change ? change.after - change.before : 0;
  const title = match.outcome === "DOUBLE_LOSS" ? t("match.result.doubleLoss") : won ? t("match.result.win") : t("match.result.loss");

  return (
    <Panel
      title={title}
      icon={won ? <Trophy className="size-6 text-primary" /> : undefined}
      text={
        match.conceded
          ? won
            ? t("match.result.opponentConceded")
            : t("match.result.youConceded")
          : match.outcome === "DOUBLE_LOSS"
            ? t("match.result.noWinner")
            : t("match.result.score", { score: match.declaration?.score ?? "—" })
      }
    >
      {!match.ranked && <p className="text-sm text-muted-foreground">{t("match.result.unranked")}</p>}
      {change && (
        <div className="flex items-baseline gap-2 font-mono tabular-nums">
          <span
            data-delta={delta}
            aria-label={t("match.result.delta", { delta: `${delta >= 0 ? "+" : ""}${delta}` })}
            className={cn("text-2xl font-semibold", delta >= 0 ? "text-primary" : "text-destructive")}
          >
            {delta >= 0 ? "+" : ""}
            {delta}
          </span>
          <span className="text-muted-foreground">→ {change.after}</span>
        </div>
      )}
      <BackButton label={t("match.result.playAgain")} />
    </Panel>
  );
}

export function Panel({
  title,
  text,
  icon,
  children,
}: {
  title: string;
  text: string;
  icon?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {icon}
          {title}
        </CardTitle>
        <CardDescription>{text}</CardDescription>
      </CardHeader>
      {children && <CardContent className="flex flex-wrap items-center gap-3">{children}</CardContent>}
    </Card>
  );
}

export function ConfirmButton({
  label,
  icon,
  confirmText,
  onConfirm,
  variant,
  disabled,
}: {
  label: string;
  icon: React.ReactNode;
  confirmText: string;
  onConfirm: () => void;
  variant: "outline" | "destructive";
  disabled?: boolean;
}) {
  return (
    <Button
      size="lg"
      variant={variant}
      disabled={disabled}
      onClick={() => {
        if (window.confirm(confirmText)) onConfirm();
      }}
    >
      {icon} {label}
    </Button>
  );
}

export function BackButton({ label }: { label?: string }) {
  const t = useT();
  return (
    <Link href="/play" className={buttonVariants({ size: "lg", variant: "outline" })}>
      {label ?? t("common.back")}
    </Link>
  );
}

function winnerId(players: PublicMatch["players"], outcome: MatchOutcome | null) {
  if (outcome === "P1_WIN") return players[0].id;
  if (outcome === "P2_WIN") return players[1].id;
  return null;
}

function describeDeclaration(t: T, match: PublicMatch, me: PublicPlayer) {
  const d = match.declaration!;
  const dice = d.diceWinnerId === me.id ? t("match.declaration.youDice") : t("match.declaration.opponentDice");
  if (d.outcome === "DOUBLE_LOSS") return t("match.declaration.noWinner", { dice });
  const winner = winnerId(match.players, d.outcome) === me.id ? t("match.declaration.youWin") : t("match.declaration.opponentWins");
  return t("match.declaration.win", { winner, score: d.score ?? "", dice });
}
