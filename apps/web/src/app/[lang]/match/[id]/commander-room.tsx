"use client";

import { type CommanderCommand, type CommanderMatch, commanderSurvivor, type PublicPlayer } from "@ygo/shared";
import { Check, Clock, Eye, Gavel, ThumbsUp, Trophy } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { CommanderFullscreenBar, MyCounters, SeatSummary } from "@/components/commander/counters";
import { JudgeVoices } from "@/components/judge-voice";
import { MatchChat } from "@/components/match-chat";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { formatLabel } from "@/lib/format-label";
import { useLocalMedia } from "@/lib/media";
import { usePeerConnection } from "@/lib/peer";
import { actionErrorMessage, formatCountdown, type RealtimeSocket, useSocket } from "@/lib/realtime";
import { useSpectatorUplink } from "@/lib/spectate";
import { cn } from "@/lib/utils";
import {
  BackButton,
  ConfirmButton,
  type MatchAct,
  MEDIA_STATUSES,
  Panel,
  PlayerCard,
  useMicShortcut,
  useRejoinWhenListening,
} from "./match-room";
import { LocalPreview, RemoteVideo } from "./video-stage";

/** À 3-4 joueurs, chaque joueur envoie sa vidéo à 2 ou 3 adversaires : débit plafonné par adversaire. */
const MULTIPLAYER_MAX_BITRATE = 1_000_000;

type Props = { match: CommanderMatch; userId: string; act: MatchAct; pending: boolean; now: number; equalCameras: boolean };

/** Salle d'une partie de Commander (Magic) : 2 à 4 joueurs, une seule partie, sans chrono. */
export function CommanderRoom({ match, userId, act, pending, now, equalCameras }: Props) {
  const t = useT();
  const { socket, connected } = useSocket();
  const matchId = match.id;
  const mySeat = Math.max(0, match.players.findIndex((p) => p.id === userId));
  const mediaActive = MEDIA_STATUSES.includes(match.status);
  const media = useLocalMedia(mediaActive);
  const uplink = useSpectatorUplink({ socket, connected, matchId, localStream: media.stream, enabled: mediaActive });
  const [chatOpen, setChatOpen] = useState(false);
  useMicShortcut(media.toggleMic);
  useRejoinWhenListening(matchId);

  const send = useCallback(
    async (command: CommanderCommand) => {
      const response = await socket.emitWithAck("commander:action", { matchId, command });
      if (!response.ok) toast.error(actionErrorMessage(response.error));
      return response.ok;
    },
    [socket, matchId],
  );

  const count = match.playerCount;
  const opponents = match.players.map((player, seat) => ({ player, seat })).filter(({ seat }) => seat !== mySeat);
  const playing = match.status === "IN_PROGRESS";
  const deadline = match.status === "READY_CHECK" ? match.readyDeadline : match.status === "AWAITING_CONFIRMATION" ? match.phaseDeadline : null;
  const remaining = deadline ? new Date(deadline).getTime() - now : null;

  const tiles = opponents.map(({ player, seat }) => (
    <div key={player.id} className="flex flex-col gap-2">
      <OpponentVideo
        socket={socket}
        connected={connected}
        matchId={matchId}
        opponent={player}
        polite={mySeat > seat}
        localStream={media.stream}
        micMuted={media.micMuted}
        enabled={mediaActive}
        maxBitrate={count > 2 ? MULTIPLAYER_MAX_BITRATE : undefined}
        overlay={
          match.status !== "READY_CHECK" && (
            <CommanderFullscreenBar live={match.live} seat={mySeat} opponentSeat={seat} players={match.players} send={send} disabled={!playing} />
          )
        }
      />
      {match.status !== "READY_CHECK" && (
        <SeatSummary live={match.live} seat={seat} players={match.players} compact className="rounded-lg border px-3 py-2" />
      )}
    </div>
  ));
  const local = <LocalPreview media={media} />;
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
  const readyCards = match.status === "READY_CHECK" && (
    <div className="grid gap-3 sm:grid-cols-2">
      {match.players.map((player, seat) => (
        <PlayerCard key={player.id} player={player} label={seat === mySeat ? t("match.you") : t("commander.seat", { seat: seat + 1 })} showReady />
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <JudgeVoices streams={uplink.judgeVoices} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            {formatLabel(t, "MTG_COMMANDER")} · {t("commander.players", { count })} · {t("watch.unranked")}
            {uplink.spectators > 0 && (
              <span className="flex items-center gap-1 text-primary" title={t("match.spectatorsTitle")}>
                <Eye className="size-3.5" /> {t("match.spectators", { count: uplink.spectators })}
              </span>
            )}
          </p>
          <h1 className="text-2xl font-semibold">{t(`commander.phase.${match.status}`)}</h1>
        </div>
        {remaining !== null && (
          <div className={cn("flex items-center gap-2 rounded-lg border px-4 py-2 font-mono text-3xl tabular-nums", remaining < 60_000 && "border-destructive/50 text-destructive")}>
            <Clock className="size-6" />
            {formatCountdown(remaining)}
          </div>
        )}
      </div>

      {mediaActive ? (
        count === 2 ? (
          equalCameras ? (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                {tiles}
                {local}
              </div>
              {readyCards}
            </>
          ) : (
            <div className="grid gap-4 lg:grid-cols-3 2xl:grid-cols-4">
              <div className="lg:col-span-2 2xl:col-span-3">{tiles}</div>
              <div className="flex flex-col gap-4">
                {local}
                {readyCards}
                {chat}
              </div>
            </div>
          )
        ) : (
          <>
            {/* 3 joueurs : deux adversaires côte à côte ; 4 joueurs : grille 2 × 2 avec sa propre caméra. */}
            <div className="grid gap-4 md:grid-cols-2">
              {tiles}
              {count === 4 && local}
            </div>
            {readyCards}
          </>
        )
      ) : null}

      {match.status !== "READY_CHECK" && match.status !== "CANCELLED" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <MyCounters live={match.live} seat={mySeat} players={match.players} send={send} disabled={!playing} />
          <div className="flex flex-col gap-4 lg:col-span-2">
            {count === 3 && mediaActive && <div className="max-w-md">{local}</div>}
            {(count > 2 || equalCameras || !mediaActive) && chat}
          </div>
        </div>
      )}
      {(match.status === "READY_CHECK" && (count > 2 || equalCameras)) || match.status === "CANCELLED" ? chat : null}

      {!connected && (
        <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{t("match.reconnecting")}</p>
      )}

      <CommanderPhasePanel match={match} userId={userId} act={act} pending={pending} cameraReady={media.stream !== null} />
    </div>
  );
}

/** Vidéo d'un adversaire : une connexion pair-à-pair par adversaire (le siège le plus bas fait l'offre). */
function OpponentVideo({
  socket,
  connected,
  matchId,
  opponent,
  polite,
  localStream,
  micMuted,
  enabled,
  maxBitrate,
  overlay,
}: {
  socket: RealtimeSocket;
  connected: boolean;
  matchId: string;
  opponent: PublicPlayer;
  polite: boolean;
  localStream: MediaStream | null;
  micMuted: boolean;
  enabled: boolean;
  maxBitrate?: number;
  overlay: React.ReactNode;
}) {
  const peer = usePeerConnection({ socket, connected, matchId, opponentId: opponent.id, polite, localStream, micMuted, enabled, maxBitrate });
  return (
    <RemoteVideo
      stream={peer.remoteStream}
      status={peer.status}
      present={peer.opponentPresent}
      remoteMedia={peer.remoteMedia}
      opponentName={opponent.username}
      fullscreenOverlay={overlay}
    />
  );
}

/** Classement de la partie : vainqueur, joueurs encore en jeu, puis éliminés du dernier au premier. */
export function commanderStandings(match: CommanderMatch) {
  const seats = match.players.map((_, seat) => seat);
  const winnerSeat = match.players.findIndex((p) => p.id === match.winnerId);
  const eliminated = [...match.live.eliminated].reverse();
  const alive = seats.filter((s) => s !== winnerSeat && !eliminated.includes(s));
  return [...(winnerSeat >= 0 ? [winnerSeat] : []), ...alive, ...eliminated].map((seat) => match.players[seat]);
}

function CommanderPhasePanel({
  match,
  userId,
  act,
  pending,
  cameraReady,
}: {
  match: CommanderMatch;
  userId: string;
  act: MatchAct;
  pending: boolean;
  cameraReady: boolean;
}) {
  const t = useT();
  const me = match.players.find((p) => p.id === userId);
  const nameOf = (id: string | null) => match.players.find((p) => p.id === id)?.username ?? "?";

  switch (match.status) {
    case "READY_CHECK":
      return (
        <Panel title={me?.ready ? t("commander.waitingOthers") : t("match.readyCheck.title")} text={t("commander.readyText")}>
          <Button size="lg" disabled={me?.ready || pending || !cameraReady} onClick={() => act("match:ready")}>
            <Check /> {me?.ready ? t("match.readyCheck.youAreReady") : t("match.readyCheck.imReady")}
          </Button>
          {!cameraReady && <p className="text-sm text-muted-foreground">{t("match.readyCheck.cameraNeeded")}</p>}
        </Panel>
      );

    case "IN_PROGRESS":
      return <DeclarePanel match={match} userId={userId} act={act} pending={pending} />;

    case "AWAITING_CONFIRMATION": {
      const d = match.declaration!;
      const summary = d.winnerId ? t("commander.declaredWin", { name: nameOf(d.winnerId) }) : t("commander.declaredDraw");
      const confirmations = t("commander.confirmations", { done: d.confirmedBy.length, total: match.playerCount });
      if (d.confirmedBy.includes(userId)) {
        return <Panel title={t("match.confirmation.waiting")} text={`${summary} ${confirmations}`} />;
      }
      return (
        <Panel title={t("match.confirmation.declared", { name: nameOf(d.byId) })} text={`${summary} ${confirmations}`}>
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
        <Panel title={t("match.disputed.title")} text={t("commander.disputedText")}>
          <BackButton />
        </Panel>
      );

    case "COMPLETED": {
      const won = match.winnerId === userId;
      const title = match.winnerId === null ? t("commander.draw") : won ? t("match.result.win") : t("commander.winOf", { name: nameOf(match.winnerId) });
      return (
        <Panel
          title={title}
          icon={won ? <Trophy className="size-6 text-primary" /> : undefined}
          text={match.conceded ? t("commander.othersConceded") : t("commander.notRanked")}
        >
          {match.winnerId !== null && (
            <ol className="w-full list-decimal pl-5 text-sm" aria-label={t("commander.standings")}>
              {commanderStandings(match).map((player) => (
                <li key={player.id} className={cn(player.id === userId && "font-semibold")}>
                  {player.username}
                </li>
              ))}
            </ol>
          )}
          <BackButton label={t("match.result.playAgain")} />
        </Panel>
      );
    }

    case "CANCELLED":
      return (
        <Panel title={t("match.phase.CANCELLED")} text={t(`match.cancelled.${match.cancelReason ?? "ADMIN"}`)}>
          <BackButton />
        </Panel>
      );

    default:
      return null;
  }
}

/** Fin de partie : un joueur annonce le vainqueur (le dernier en jeu est proposé) ou une partie nulle. */
function DeclarePanel({ match, userId, act, pending }: { match: CommanderMatch; userId: string; act: MatchAct; pending: boolean }) {
  const t = useT();
  const survivor = commanderSurvivor(match.live);
  const suggested = survivor !== null ? match.players[survivor].id : null;
  const [choice, setChoice] = useState<string>(suggested ?? userId);
  const [open, setOpen] = useState(false);

  return (
    <Panel
      title={suggested ? t("commander.lastStanding", { name: match.players[survivor!].username }) : t("commander.goodGame")}
      text={suggested ? t("commander.declareNow") : t("commander.inProgressText")}
    >
      {!open ? (
        <Button size="lg" variant={suggested ? "default" : "outline"} onClick={() => setOpen(true)} disabled={pending}>
          <Trophy /> {t("commander.declare")}
        </Button>
      ) : (
        <form
          className="flex w-full flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void act("commander:declare", { winnerId: choice === "DRAW" ? null : choice }).then((ok) => ok && setOpen(false));
          }}
        >
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-2 text-sm font-medium">{t("commander.whoWon")}</legend>
            {[...match.players.map((p) => ({ id: p.id, label: p.id === userId ? t("commander.me") : p.username })), { id: "DRAW", label: t("commander.draw") }].map(
              (option) => (
                <label
                  key={option.id}
                  className={cn("cursor-pointer rounded-md border px-3 py-1.5 text-sm", choice === option.id && "border-primary bg-primary/10")}
                >
                  <input type="radio" name="winner" className="sr-only" checked={choice === option.id} onChange={() => setChoice(option.id)} />
                  {option.label}
                </label>
              ),
            )}
          </fieldset>
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {t("common.validate")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}
