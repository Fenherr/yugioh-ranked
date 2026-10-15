"use client";

import {
  type ActionError,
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
import { MatchChat } from "@/components/match-chat";
import { useLocalMedia } from "@/lib/media";
import { usePeerConnection } from "@/lib/peer";
import { useSpectatorUplink } from "@/lib/spectate";
import { actionErrorMessage, formatCountdown, useServerClock, useSocket, useSocketEvent } from "@/lib/realtime";
import { cn } from "@/lib/utils";
import { DeclareDialog } from "./declare-dialog";
import { MyLp, OpponentLp, ScoreBar } from "./lp-panel";
import { LocalPreview, RemoteVideo } from "./video-stage";

type MatchEvent = Exclude<
  keyof ClientToServerEvents,
  "session:get" | "queue:join" | "queue:leave" | "match:join" | "live:action" | "rtc:ice-servers" | "rtc:signal"
>;

/** Phases pendant lesquelles caméras et micros restent actifs. */
const MEDIA_STATUSES: PublicMatch["status"][] = ["READY_CHECK", "IN_PROGRESS", "RESULT_ENTRY", "AWAITING_CONFIRMATION"];

const PHASE_LABELS: Record<PublicMatch["status"], string> = {
  READY_CHECK: "En attente des joueurs",
  IN_PROGRESS: "Duel en cours",
  RESULT_ENTRY: "Saisie du résultat",
  AWAITING_CONFIRMATION: "Confirmation du résultat",
  DISPUTED: "Litige",
  COMPLETED: "Match terminé",
  CANCELLED: "Match annulé",
};

export function MatchRoom({ matchId, userId }: { matchId: string; userId: string }) {
  const { socket, connected } = useSocket();
  const [match, setMatch] = useState<PublicMatch | null>(null);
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
      (state: PublicMatch) => {
        if (state.id !== matchId) return;
        setMatch(state);
        setOffset(new Date(state.serverNow).getTime() - Date.now());
      },
      [matchId],
    ),
  );

  const act = useCallback(
    async (event: MatchEvent, extra: Record<string, unknown> = {}) => {
      setPending(true);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- payload validé par le serveur
      const response = await (socket.emitWithAck as any)(event, { matchId, ...extra });
      setPending(false);
      if (!response.ok) toast.error(actionErrorMessage(response.error));
      return response.ok as boolean;
    },
    [socket, matchId],
  );

  const sendLive = useCallback(
    async (command: LiveCommand) => {
      const response = await socket.emitWithAck("live:action", { matchId, command });
      if (!response.ok) toast.error(actionErrorMessage(response.error));
      return response.ok;
    },
    [socket, matchId],
  );

  // Les hooks média sont appelés avant tout retour anticipé (règles des hooks).
  const mySlot: Slot = match?.players[1].id === userId ? 1 : 0;
  const opponentId = match?.players[mySlot === 0 ? 1 : 0].id ?? "";
  const mediaActive = match !== null && MEDIA_STATUSES.includes(match.status);
  const media = useLocalMedia(mediaActive);
  const peer = usePeerConnection({
    socket,
    connected,
    matchId,
    opponentId,
    polite: mySlot === 1,
    localStream: media.stream,
    micMuted: media.micMuted,
    enabled: mediaActive && opponentId !== "",
  });

  // Les judges présents dans la salle reçoivent aussi la caméra et le micro du joueur.
  const uplink = useSpectatorUplink({ socket, connected, matchId, localStream: media.stream, enabled: mediaActive });
  // Ouvert / replié : conservé ici car le chat change de place à la fin du match.
  const [chatOpen, setChatOpen] = useState(false);

  // Raccourci clavier M : couper / rétablir le micro (hors saisie de texte).
  const { toggleMic } = media;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select") || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "m" || event.key === "M") toggleMic();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleMic]);

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Match inaccessible</CardTitle>
          <CardDescription>{actionErrorMessage(error)}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/play" className={buttonVariants()}>
            Retour
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (!match) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Connexion au match…
      </div>
    );
  }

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

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            {match.ranked ? "Duel classé" : "Duel non classé"} · Bo3 · 50 minutes
            {uplink.spectators > 0 && (
              <span className="flex items-center gap-1 text-primary" title="Membres qui regardent ce match">
                <Eye className="size-3.5" /> {uplink.spectators} spectateur{uplink.spectators > 1 ? "s" : ""}
              </span>
            )}
          </p>
          <h1 className="text-2xl font-semibold">{PHASE_LABELS[match.status]}</h1>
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
              <span className="text-sm text-primary" title="Temps additionnel accordé par un judge">
                +{Math.round(match.extensionMs / 60_000)} min
              </span>
            )}
          </div>
        )}
      </div>

      {mediaActive ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <RemoteVideo
              stream={peer.remoteStream}
              status={peer.status}
              present={peer.opponentPresent}
              remoteMedia={peer.remoteMedia}
              opponentName={opponent.username}
            />
          </div>
          <div className="flex flex-col gap-4">
            <LocalPreview media={media} />
            {/* Sur mobile, pendant le duel, le bandeau de score suffit à identifier les joueurs. */}
            <div className={cn("flex flex-col gap-4", match.status !== "READY_CHECK" && "max-lg:hidden")}>
              <PlayerCard player={me} label="Vous" showReady={match.status === "READY_CHECK"} />
              <PlayerCard player={opponent} label="Adversaire" showReady={match.status === "READY_CHECK"} />
            </div>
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
          </div>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <PlayerCard player={me} label="Vous" showReady={false} />
            <PlayerCard player={opponent} label="Adversaire" showReady={false} />
          </div>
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
        </>
      )}

      {match.status !== "READY_CHECK" && match.status !== "CANCELLED" && (
        <div className="flex flex-col gap-4">
          <ScoreBar live={match.live} mySlot={mySlot} myName={me.username} opponentName={opponent.username} />
          <div className="grid gap-4 md:grid-cols-2">
            <MyLp live={match.live} slot={mySlot} send={sendLive} disabled={match.status !== "IN_PROGRESS"} />
            <OpponentLp live={match.live} slot={mySlot === 0 ? 1 : 0} name={opponent.username} />
          </div>
        </div>
      )}

      {!connected && (
        <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          Connexion perdue, reconnexion en cours…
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

function PlayerCard({ player, label, showReady }: { player: PublicPlayer; label: string; showReady: boolean }) {
  return (
    <Card size="sm">
      <CardContent className="flex items-center justify-between">
        <div>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-lg font-semibold">{player.username}</p>
          <p className="text-sm text-muted-foreground tabular-nums">Cote {player.rating}</p>
        </div>
        {showReady &&
          (player.ready ? (
            <Badge className="gap-1">
              <Check className="size-3" /> Prêt
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1">
              <Hourglass className="size-3" /> En attente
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
  switch (match.status) {
    case "READY_CHECK":
      return (
        <Panel
          title={me.ready ? "En attente de votre adversaire" : "Êtes-vous prêt ?"}
          text="Placez votre caméra au-dessus de votre terrain et vérifiez que votre adversaire le voit bien. Le chrono de 50 minutes démarre dès que les deux joueurs sont prêts. Sans réponse des deux sous 2 minutes, le match est annulé sans perte de points."
        >
          <Button size="lg" disabled={me.ready || pending || !cameraReady} onClick={() => act("match:ready")}>
            <Check /> {me.ready ? "Vous êtes prêt" : "Je suis prêt"}
          </Button>
          {!cameraReady && <p className="text-sm text-muted-foreground">Activez votre caméra pour pouvoir vous déclarer prêt.</p>}
        </Panel>
      );

    case "IN_PROGRESS":
      return (
        <Panel
          title={suggestedScore ? `Vous remportez le Bo3 ${suggestedScore} !` : "Bon duel !"}
          text={
            suggestedScore
              ? "Déclarez votre victoire : votre adversaire devra la confirmer."
              : "Dès que vous avez remporté deux manches, déclarez votre victoire. Votre adversaire devra la confirmer."
          }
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
            label="Match terminé"
            confirmText="Passer à la saisie du résultat ? Sans saisie sous 5 minutes, le match sera annulé."
            onConfirm={() => act("match:finish")}
            disabled={pending}
          />
          <ConfirmButton
            variant="destructive"
            icon={<ThumbsDown />}
            label="Abandonner"
            confirmText="Abandonner donne immédiatement la victoire à votre adversaire. Continuer ?"
            onConfirm={() => act("match:concede")}
            disabled={pending}
          />
        </Panel>
      );

    case "RESULT_ENTRY":
      return (
        <Panel
          title={match.timeExpired ? "Temps écoulé" : "Saisissez le résultat"}
          text={
            match.timeExpired
              ? "Si un joueur avait remporté deux manches, il déclare sa victoire. Sinon, c'est une défaite pour les deux joueurs (appliquée automatiquement au bout de 5 minutes)."
              : "Le gagnant déclare sa victoire. Sans saisie sous 5 minutes, le match est annulé."
          }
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
            label="Abandonner"
            confirmText="Abandonner donne immédiatement la victoire à votre adversaire. Continuer ?"
            onConfirm={() => act("match:concede")}
            disabled={pending}
          />
        </Panel>
      );

    case "AWAITING_CONFIRMATION": {
      const declaration = match.declaration!;
      const summary = describeDeclaration(match, me);
      if (declaration.byId === me.id) {
        return (
          <Panel
            title="En attente de confirmation"
            text={`Vous avez déclaré : ${summary}. Sans réponse de votre adversaire avant la fin du délai, le résultat sera validé.`}
          />
        );
      }
      return (
        <Panel
          title={`${opponent.username} a déclaré un résultat`}
          text={`${summary}. Confirmez-vous ? En cas de désaccord, un administrateur tranchera. Sans réponse, le résultat sera validé automatiquement.`}
        >
          <Button size="lg" onClick={() => act("match:confirm")} disabled={pending}>
            <ThumbsUp /> Confirmer
          </Button>
          <ConfirmButton
            variant="destructive"
            icon={<Gavel />}
            label="Contester"
            confirmText="Le match sera transmis à un administrateur, qui décidera du résultat. Continuer ?"
            onConfirm={() => act("match:dispute")}
            disabled={pending}
          />
        </Panel>
      );
    }

    case "DISPUTED":
      return (
        <Panel
          title="Résultat contesté"
          text={`Déclaration : ${describeDeclaration(match, me)}. Un administrateur va examiner le match. Les cotes seront mises à jour après sa décision.`}
        >
          <BackButton />
        </Panel>
      );

    case "COMPLETED":
      return <ResultPanel match={match} me={me} />;

    case "CANCELLED":
      return (
        <Panel
          title="Match annulé"
          text={
            match.cancelReason === "READY_TIMEOUT"
              ? "Un joueur n'a pas confirmé être prêt à temps. Aucun point n'est gagné ni perdu."
              : match.cancelReason === "NO_RESULT"
                ? "Aucun résultat n'a été saisi à temps. Aucun point n'est gagné ni perdu."
                : "Le match a été annulé par un administrateur. Aucun point n'est gagné ni perdu."
          }
        >
          <BackButton />
        </Panel>
      );
  }
}

function ResultPanel({ match, me }: { match: PublicMatch; me: PublicPlayer }) {
  const won = winnerId(match.players, match.outcome) === me.id;
  const change = match.ratingChanges.find((c) => c.userId === me.id);
  const delta = change ? change.after - change.before : 0;
  const title = match.outcome === "DOUBLE_LOSS" ? "Défaite des deux joueurs" : won ? "Victoire !" : "Défaite";

  return (
    <Panel
      title={title}
      icon={won ? <Trophy className="size-6 text-primary" /> : undefined}
      text={
        match.conceded
          ? won
            ? "Votre adversaire a abandonné."
            : "Vous avez abandonné."
          : match.outcome === "DOUBLE_LOSS"
            ? "Le temps s'est écoulé sans vainqueur."
            : `Score : ${match.declaration?.score ?? "—"}`
      }
    >
      {!match.ranked && <p className="text-sm text-muted-foreground">Match non classé : aucune cote modifiée.</p>}
      {change && (
        <div className="flex items-baseline gap-2 font-mono tabular-nums">
          <span
            data-delta={delta}
            aria-label={`Variation de cote : ${delta >= 0 ? "+" : ""}${delta}`}
            className={cn("text-2xl font-semibold", delta >= 0 ? "text-primary" : "text-destructive")}
          >
            {delta >= 0 ? "+" : ""}
            {delta}
          </span>
          <span className="text-muted-foreground">→ {change.after}</span>
        </div>
      )}
      <BackButton label="Rejouer" />
    </Panel>
  );
}

function Panel({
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

function ConfirmButton({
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

function BackButton({ label = "Retour" }: { label?: string }) {
  return (
    <Link href="/play" className={buttonVariants({ size: "lg", variant: "outline" })}>
      {label}
    </Link>
  );
}

function winnerId(players: PublicMatch["players"], outcome: MatchOutcome | null) {
  if (outcome === "P1_WIN") return players[0].id;
  if (outcome === "P2_WIN") return players[1].id;
  return null;
}

function describeDeclaration(match: PublicMatch, me: PublicPlayer) {
  const d = match.declaration!;
  const dice = d.diceWinnerId === me.id ? "vous aviez gagné le dé" : "votre adversaire avait gagné le dé";
  if (d.outcome === "DOUBLE_LOSS") return `aucun vainqueur, défaite des deux joueurs (${dice})`;
  const winner = winnerId(match.players, d.outcome) === me.id ? "victoire pour vous" : "victoire de votre adversaire";
  return `${winner} ${d.score} (${dice})`;
}
