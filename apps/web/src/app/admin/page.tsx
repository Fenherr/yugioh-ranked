import { Gavel } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAdminOverview, playerName } from "@/lib/admin";
import { requireAdmin } from "@/lib/session";
import { ActionButton } from "./action-button";
import { cancelMatchAction } from "./actions";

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
  const { disputes, active, players, matchesToday } = await getAdminOverview();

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
                    {playerName(match.player1)} <span className="text-muted-foreground">vs</span> {playerName(match.player2)}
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
                    {playerName(match.player1)} <span className="text-muted-foreground">vs</span> {playerName(match.player2)}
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
    </>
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
