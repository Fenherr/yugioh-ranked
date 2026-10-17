import { DUEL_FORMATS, type DuelFormatId } from "@ygo/shared";
import { Gavel } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAdminOverview, matchPlayersLabel } from "@/lib/admin";
import { getCurrentSeason } from "@/lib/seasons";
import { requireAdmin } from "@/lib/session";
import { ActionButton } from "./action-button";
import { cancelMatchAction } from "./actions";
import { ResetSeason, WipeRanked } from "./reset-season";

const STATUS_LABELS: Record<string, string> = {
  READY_CHECK: "Ready check",
  IN_PROGRESS: "En cours",
  RESULT_ENTRY: "Saisie du résultat",
  AWAITING_CONFIRMATION: "Confirmation",
};

const formatDateTime = (date: Date) =>
  date.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  await requireAdmin();
  const [{ disputes, active, players, matchesToday }, seasons] = await Promise.all([
    getAdminOverview(),
    Promise.all(DUEL_FORMATS.map((format) => getCurrentSeason(format))),
  ]);

  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Litiges à trancher" value={disputes.length} highlight={disputes.length > 0} />
        <Stat label="Matchs en cours" value={active.length} />
        <Stat label="Matchs aujourd'hui" value={matchesToday} />
        <Stat label="Comptes" value={players} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Gavel className="size-4 text-primary" /> Litiges
          </CardTitle>
          <CardDescription>Matchs dont le résultat déclaré a été contesté. Les plus anciens en premier.</CardDescription>
        </CardHeader>
        <CardContent>
          {disputes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun litige en attente.</p>
          ) : (
            <ul className="divide-y">
              {disputes.map((match) => (
                <li key={match.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <span className="font-medium">
                    {match.format === "MTG_COMMANDER" && <span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-xs">Commander</span>}
                    {matchPlayersLabel(match)}
                  </span>
                  <span className="text-muted-foreground">contesté le {formatDateTime(match.updatedAt)}</span>
                  <Link href={`/admin/matches/${match.id}`} className={buttonVariants({ size: "sm", className: "ml-auto" })}>
                    Examiner
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Matchs en cours</CardTitle>
          <CardDescription>Un match bloqué peut être annulé : aucun joueur ne gagne ni ne perd de points.</CardDescription>
        </CardHeader>
        <CardContent>
          {active.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun match en cours.</p>
          ) : (
            <ul className="divide-y">
              {active.map((match) => (
                <li key={match.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <span className="font-medium">
                    {match.format === "MTG_COMMANDER" && <span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-xs">Commander</span>}
                    {matchPlayersLabel(match)}
                  </span>
                  <span className="rounded-full border px-2 py-0.5 text-xs">{STATUS_LABELS[match.status]}</span>
                  <span className="text-muted-foreground">depuis {formatDateTime(match.createdAt)}</span>
                  <div className="ml-auto flex gap-2">
                    <Link href={`/admin/matches/${match.id}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>
                      Journal
                    </Link>
                    <ActionButton
                      action={cancelMatchAction.bind(null, match.id)}
                      label="Annuler"
                      variant="destructive"
                      confirm="Annuler ce match ? Aucun point ne sera gagné ni perdu."
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <h2 className="text-lg font-semibold">Saisons (un classement par format)</h2>
      {seasons.map((season) => (
        <SeasonCard key={season.format} format={season.format as DuelFormatId} number={season.number} startedAt={season.startedAt} />
      ))}
    </>
  );
}

/** Noms des formats dans l'administration (en français, comme le reste du panneau). */
const FORMAT_NAMES: Record<DuelFormatId, string> = {
  YGO_STANDARD: "Yu-Gi-Oh! Standard",
  YGO_GENESYS: "Yu-Gi-Oh! Genesys",
  YGO_EDISON: "Yu-Gi-Oh! Edison",
  MTG_STANDARD: "Magic Standard",
  MTG_PAUPER: "Magic Pauper",
};

function SeasonCard({ format, number, startedAt }: { format: DuelFormatId; number: number; startedAt: Date }) {
  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle>
          {FORMAT_NAMES[format]} · saison {number}
        </CardTitle>
        <CardDescription>
          Commencée le {startedAt.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}. Terminer
          la saison archive le classement final du format (consultable dans Classement et sur les profils), remet les cotes du
          format à 1500, les victoires et défaites à zéro, et les matchs de placement sont à refaire. Les matchs classés en cours
          sont annulés ; les litiges doivent être tranchés avant. L&apos;historique des matchs est conservé.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <ResetSeason format={format} />
        <div className="flex flex-col gap-2 border-t pt-4">
          <p className="text-sm text-muted-foreground">
            Effacement total : supprime aussi tous les matchs classés du format (historique, journaux, chats, appels aux judges,
            variations de cote) et les saisons archivées, puis repart de la saison 1. Les matchs non classés, les amis et
            les messages privés sont conservés. Les matchs classés en cours, litiges compris, sont annulés. Irréversible.
          </p>
          <WipeRanked format={format} />
        </div>
      </CardContent>
    </Card>
  );
}

function Stat({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <Card size="sm" className={highlight ? "border-primary/50" : undefined}>
      <CardContent>
        <p className="font-mono text-2xl font-semibold tabular-nums">{value}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}
