import type { LiveCommand } from "@ygo/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type AdminMatch, getMatchForAdmin, matchPlayersLabel, playerName } from "@/lib/admin";
import { requireAdmin } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ActionButton } from "../../action-button";
import { cancelMatchAction, resolveCommanderAction, resolveDisputeAction } from "../../actions";

type Props = PageProps<"/[lang]/admin/matches/[id]">;

const STATUS_LABELS: Record<string, string> = {
  READY_CHECK: "Ready check",
  IN_PROGRESS: "En cours",
  RESULT_ENTRY: "Saisie du résultat",
  AWAITING_CONFIRMATION: "En attente de confirmation",
  DISPUTED: "Litige",
  COMPLETED: "Terminé",
  CANCELLED: "Annulé",
};

const OUTCOME_LABELS: Record<string, (m: AdminMatch) => string> = {
  P1_WIN: (m) => `victoire de ${playerName(m.player1)}`,
  P2_WIN: (m) => `victoire de ${playerName(m.player2)}`,
  DOUBLE_LOSS: () => "défaite des deux joueurs",
  CANCEL: () => "annulation",
};

export default function AdminMatchPage({ params }: Props) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
      <MatchDetail params={params} />
    </Suspense>
  );
}

async function MatchDetail({ params }: { params: Props["params"] }) {
  await requireAdmin();
  const { id } = await params;
  const match = await getMatchForAdmin(id);
  if (!match) notFound();

  const p1 = playerName(match.player1);
  const p2 = playerName(match.player2);
  const declarer = match.declaredById === match.player1Id ? p1 : match.declaredById === match.player2Id ? p2 : null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin" className="text-sm text-muted-foreground hover:text-foreground">
          ← Retour
        </Link>
        <h2 className="text-lg font-semibold">{matchPlayersLabel(match)}</h2>
        {match.format === "MTG_COMMANDER" && <span className="rounded-full border px-2 py-0.5 text-xs">Commander · {match.playerCount} joueurs</span>}
        <span className="rounded-full border px-2 py-0.5 text-xs">{STATUS_LABELS[match.status]}</span>
      </div>

      {match.format === "MTG_COMMANDER" ? (
        <CommanderCards match={match} />
      ) : (
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Déclaration</CardTitle>
            <CardDescription>
              {declarer && match.declaredOutcome
                ? `${declarer} a déclaré : ${OUTCOME_LABELS[match.declaredOutcome](match)}${match.score ? ` ${match.score}` : ""}.`
                : "Aucune déclaration."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            <p>
              Dé gagné par :{" "}
              {match.diceWinnerId === match.player1Id ? p1 : match.diceWinnerId === match.player2Id ? p2 : "—"}
            </p>
            {match.live && (
              <p>
                Score saisi en jeu : {p1} {match.live.games[0]} – {match.live.games[1]} {p2} · PV {match.live.lp[0]} / {match.live.lp[1]}
              </p>
            )}
            <p>Chrono écoulé : {match.timeExpired ? "oui" : "non"}</p>
            {scoreCheck(match) === "mismatch" && (
              <p className="mt-1 rounded-md border border-orange-400/40 bg-orange-400/10 px-2 py-1 text-orange-300">
                ⚠ Le score saisi en jeu ne correspond pas à la déclaration.
              </p>
            )}
            {scoreCheck(match) === "untracked" && (
              <p className="text-muted-foreground">Aucune manche n&apos;a été saisie en jeu : rien à comparer.</p>
            )}
            {match.outcome && <p>Résultat final : {OUTCOME_LABELS[match.outcome](match)}</p>}
          </CardContent>
        </Card>

        <Card className={match.status === "DISPUTED" ? "border-primary/50" : undefined}>
          <CardHeader>
            <CardTitle>Décision</CardTitle>
            <CardDescription>
              {match.status === "DISPUTED"
                ? "Tranchez le litige d'après le journal. Les cotes sont mises à jour immédiatement et les joueurs prévenus."
                : match.status === "COMPLETED" || match.status === "CANCELLED"
                  ? "Ce match est clos."
                  : "Match en cours : il peut seulement être annulé."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {match.status === "DISPUTED" && (
              <>
                {(["P1_WIN", "P2_WIN", "DOUBLE_LOSS"] as const).map((resolution) => (
                  <ActionButton
                    key={resolution}
                    action={resolveDisputeAction.bind(null, match.id, resolution)}
                    label={OUTCOME_LABELS[resolution](match).replace(/^./, (c) => c.toUpperCase())}
                    variant={resolution === "DOUBLE_LOSS" ? "secondary" : "default"}
                    confirm={`Confirmer : ${OUTCOME_LABELS[resolution](match)} ?`}
                  />
                ))}
                <ActionButton
                  action={resolveDisputeAction.bind(null, match.id, "CANCEL")}
                  label="Annuler le match"
                  variant="destructive"
                  confirm="Annuler ce match ? Aucun point ne sera gagné ni perdu."
                />
              </>
            )}
            {["READY_CHECK", "IN_PROGRESS", "RESULT_ENTRY", "AWAITING_CONFIRMATION"].includes(match.status) && (
              <ActionButton
                action={cancelMatchAction.bind(null, match.id)}
                label="Annuler le match"
                variant="destructive"
                confirm="Annuler ce match ? Aucun point ne sera gagné ni perdu."
              />
            )}
          </CardContent>
        </Card>
      </div>
      )}

      {match.chatMessages.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Chat du match</CardTitle>
            <CardDescription>Échanges entre les joueurs et le judge, avec les messages système.</CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="flex flex-col gap-1 text-sm">
              {match.chatMessages.map((message) => (
                <li key={message.id} className="flex gap-3">
                  <time className="w-16 shrink-0 font-mono text-xs text-muted-foreground tabular-nums" dateTime={message.createdAt.toISOString()}>
                    {relativeTime(message.createdAt, match.startedAt)}
                  </time>
                  {message.author ? (
                    <span>
                      <span className="font-medium">{message.author.displayUsername ?? message.author.username}</span> : {message.body}
                    </span>
                  ) : (
                    <span className="text-muted-foreground italic">{message.body}</span>
                  )}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Journal du match</CardTitle>
          <CardDescription>Chaque action horodatée, depuis la création du match (temps relatif au début du duel).</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="flex flex-col text-sm">
            {match.events.map((event) => {
              const author = event.userId ? match.authors[event.userId] : null;
              return (
                <li key={event.id} className="flex gap-3 border-t py-1.5 first:border-t-0">
                  <time className="w-16 shrink-0 font-mono text-xs text-muted-foreground tabular-nums" dateTime={event.createdAt.toISOString()}>
                    {relativeTime(event.createdAt, match.startedAt)}
                  </time>
                  <span className={cn(author?.admin && "font-medium text-primary")}>
                    {author && <span className="font-medium">{author.admin ? `[Admin] ${author.name}` : author.name} · </span>}
                    {describe(event.type, event.payload, match)}
                  </span>
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>
    </>
  );
}

/** Commander : déclaration, compteurs de chaque joueur et décision (vainqueur, partie nulle ou annulation). */
function CommanderCards({ match }: { match: AdminMatch }) {
  const names = match.seats.map((s) => playerName(s.user));
  const nameOf = (id: string | null) => (id ? (match.seats.find((s) => s.user.id === id) ? playerName(match.seats.find((s) => s.user.id === id)!.user) : "?") : null);
  const declarer = nameOf(match.declaredById);
  const confirmed = match.confirmedBy.map((id) => nameOf(id)).join(", ");
  const live = match.commanderLive;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Déclaration</CardTitle>
          <CardDescription>
            {declarer
              ? `${declarer} a annoncé : ${match.declaredWinnerId ? `victoire de ${nameOf(match.declaredWinnerId)}` : "partie nulle"}. Confirmé par : ${confirmed || "—"}.`
              : "Aucune déclaration."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-1 text-sm">
          {live &&
            live.seats.map((seat, i) => (
              <p key={i}>
                {names[i]} : {seat.life} PV · poison {seat.poison}
                {seat.commanderDamage.some((d) => d > 0) &&
                  ` · commandants ${seat.commanderDamage.map((d, from) => (from === i || d === 0 ? null : `${names[from]} ${d}`)).filter(Boolean).join(", ")}`}
                {seat.conceded && " · a abandonné"}
              </p>
            ))}
          {live && live.eliminated.length > 0 && <p>Ordre d&apos;élimination : {live.eliminated.map((i) => names[i]).join(", ")}</p>}
          {match.status === "COMPLETED" && <p>Résultat final : {match.winnerId ? `victoire de ${nameOf(match.winnerId)}` : "partie nulle"}</p>}
        </CardContent>
      </Card>

      <Card className={match.status === "DISPUTED" ? "border-primary/50" : undefined}>
        <CardHeader>
          <CardTitle>Décision</CardTitle>
          <CardDescription>
            {match.status === "DISPUTED"
              ? "Tranchez le litige d'après le journal (partie jamais classée : aucune cote modifiée)."
              : match.status === "COMPLETED" || match.status === "CANCELLED"
                ? "Cette partie est close."
                : "Partie en cours : elle peut seulement être annulée."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {match.status === "DISPUTED" && (
            <>
              {match.seats.map((seat) => (
                <ActionButton
                  key={seat.user.id}
                  action={resolveCommanderAction.bind(null, match.id, seat.user.id)}
                  label={`Victoire de ${playerName(seat.user)}`}
                  confirm={`Confirmer : victoire de ${playerName(seat.user)} ?`}
                />
              ))}
              <ActionButton
                action={resolveCommanderAction.bind(null, match.id, null)}
                label="Partie nulle"
                variant="secondary"
                confirm="Confirmer : partie nulle ?"
              />
              <ActionButton
                action={resolveCommanderAction.bind(null, match.id, "CANCEL")}
                label="Annuler la partie"
                variant="destructive"
                confirm="Annuler cette partie ?"
              />
            </>
          )}
          {["READY_CHECK", "IN_PROGRESS", "AWAITING_CONFIRMATION"].includes(match.status) && (
            <ActionButton
              action={cancelMatchAction.bind(null, match.id)}
              label="Annuler la partie"
              variant="destructive"
              confirm="Annuler cette partie ?"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Compare la déclaration au score des manches saisi pendant le duel.
 * « untracked » : aucune manche saisie (les joueurs ne tiennent pas toujours le score en jeu).
 */
function scoreCheck(match: AdminMatch): "ok" | "mismatch" | "untracked" | null {
  if (!match.live || !match.declaredOutcome || match.declaredOutcome === "DOUBLE_LOSS") return null;
  const [g1, g2] = match.live.games;
  if (g1 + g2 === 0) return "untracked";
  const [winner, loser] = match.declaredOutcome === "P1_WIN" ? [g1, g2] : [g2, g1];
  if (loser > winner) return "mismatch";
  if (winner >= 2 && match.score !== `2-${loser}`) return "mismatch";
  return "ok";
}

/** « +12:34 » depuis le début du duel, ou l'heure si le duel n'a pas démarré. */
function relativeTime(at: Date, startedAt: Date | null) {
  if (!startedAt || at < startedAt) return at.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const seconds = Math.floor((at.getTime() - startedAt.getTime()) / 1000);
  return `+${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const COUNTER_LABELS: Record<string, string> = { LIFE: "PV", POISON: "poison", COMMANDER: "blessures de commandant" };

function describe(type: string, payload: unknown, match: AdminMatch): string {
  const data = (payload ?? {}) as {
    command?: LiveCommand;
    lp?: [number, number];
    claim?: string;
    score?: string;
    diceWinnerId?: string;
    resolution?: string | { winnerId: string | null };
    winnerId?: string | null;
    seat?: number;
    life?: number;
    poison?: number;
  };
  const seatName = (seat: number | undefined) => (seat === undefined ? "?" : playerName(match.seats[seat]?.user ?? match.player1));
  const winnerName = (id: string | null | undefined) =>
    id ? playerName(match.seats.find((s) => s.user.id === id)?.user ?? match.player1) : null;
  if (match.format === "MTG_COMMANDER") {
    const command = data.command as { type?: string; amount?: number; from?: number } | undefined;
    const state = `→ ${seatName(data.seat)} : ${data.life ?? "?"} PV, poison ${data.poison ?? "?"}`;
    switch (type) {
      case "CREATED":
        return `Partie de Commander créée (${match.playerCount} joueurs)`;
      case "COMMANDER_LIFE":
      case "COMMANDER_POISON":
        return `${command?.amount && command.amount > 0 ? "+" : ""}${command?.amount} ${COUNTER_LABELS[type.slice("COMMANDER_".length)]} ${state}`;
      case "COMMANDER_COMMANDER":
        return `${command?.amount && command.amount > 0 ? "+" : ""}${command?.amount} blessures du commandant de ${seatName(command?.from)} ${state}`;
      case "COMMANDER_UNDO":
        return `annule sa dernière modification ${state}`;
      case "COMMANDER_CONCEDE":
        return "abandonne la partie";
      case "JUDGE_JUDGE_SET":
        return `corrige les compteurs (judge) ${state}`;
      case "DECLARE":
        return `annonce : ${winnerName(data.winnerId) ? `victoire de ${winnerName(data.winnerId)}` : "partie nulle"}`;
      case "LAST_STANDING":
        return `Tous les autres ont abandonné : victoire de ${winnerName(data.winnerId)}`;
      case "JUDGE_DECISION":
        return `décision du judge : ${winnerName(data.winnerId) ? `victoire de ${winnerName(data.winnerId)}` : "partie nulle"}`;
      case "ADMIN_RESOLVE": {
        const resolution = data.resolution;
        if (resolution === "CANCEL") return "Décision : annulation";
        const winner = typeof resolution === "object" ? winnerName(resolution.winnerId) : null;
        return `Décision : ${winner ? `victoire de ${winner}` : "partie nulle"}`;
      }
    }
  }
  switch (type) {
    case "CREATED":
      return "Match créé par le matchmaking";
    case "READY":
      return "est prêt";
    case "READY_TIMEOUT":
      return "Ready check expiré : match annulé";
    case "LP": {
      const op = data.command?.type === "LP" ? data.command.op : null;
      const change = op?.kind === "delta" ? `${op.amount > 0 ? "+" : ""}${op.amount}` : op?.kind === "halve" ? "÷2" : op?.kind === "set" ? `fixés à ${op.value}` : "";
      return `PV ${change} → PV : ${data.lp?.join(" / ") ?? "?"}`;
    }
    case "LP_UNDO":
      return `annule sa dernière modification de PV → PV : ${data.lp?.join(" / ") ?? "?"}`;
    case "GAME_LOST":
      return "concède la manche";
    case "GAME_UNDO":
      return "annule la manche concédée";
    case "FINISH":
      return "déclare le match terminé (passage à la saisie)";
    case "TIME_UP":
      return "Fin du chrono de 50 minutes";
    case "DECLARE": {
      const dice = data.diceWinnerId === match.player1Id ? playerName(match.player1) : playerName(match.player2);
      return data.claim === "WIN"
        ? `déclare sa victoire ${data.score} (dé gagné par ${dice})`
        : `déclare « aucun vainqueur » (dé gagné par ${dice})`;
    }
    case "CONFIRM":
      return "confirme le résultat";
    case "DISPUTE":
      return "conteste le résultat";
    case "CONCEDE":
      return "abandonne";
    case "RESULT_TIMEOUT":
      return "Délai de saisie écoulé";
    case "CONFIRMATION_TIMEOUT":
      return "Délai de confirmation écoulé : déclaration validée";
    case "ADMIN_RESOLVE":
      return `Décision : ${OUTCOME_LABELS[String(data.resolution ?? "CANCEL")]?.(match) ?? data.resolution}`;
    case "ADMIN_CANCEL":
      return "Match annulé par l'administration";
    case "JUDGE_CALL":
      return "appelle un judge";
    case "JUDGE_TAKE":
      return "prend l'appel (judge)";
    case "JUDGE_CLOSE":
      return "clôture l'appel (judge)";
    case "JUDGE_EXTEND":
      return "accorde du temps additionnel (judge)";
    case "JUDGE_JUDGE_SET":
      return `corrige PV et manches (judge) → PV : ${data.lp?.join(" / ") ?? "?"}`;
    case "JUDGE_GAME_LOST":
      return `inflige une perte de manche (judge) → PV : ${data.lp?.join(" / ") ?? "?"}`;
    case "JUDGE_DECISION":
      return "décision du judge sur le match";
    default:
      return type;
  }
}
