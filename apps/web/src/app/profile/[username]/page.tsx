import { PLACEMENT_MATCHES, tierFor } from "@ygo/shared";
import { Dices } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { type ChartPoint, RatingChart } from "@/components/rating-chart";
import { TierBadge } from "@/components/tier-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  type DiceStats,
  getDiceStats,
  getMatchHistory,
  getProfile,
  getRatingHistory,
  type HistoryEntry,
  type MatchResult,
  parsePage,
  type Profile,
} from "@/lib/stats";
import { getCurrentSeason, getSeasonHistory } from "@/lib/seasons";
import { cn } from "@/lib/utils";

type Props = PageProps<"/profile/[username]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  const profile = await getProfile(decodeURIComponent(username));
  return { title: profile ? `Profil de ${profile.displayName}` : "Joueur introuvable" };
}

export default function ProfilePage({ params, searchParams }: Props) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <Suspense fallback={<div className="h-[32rem] animate-pulse rounded-xl bg-muted" />}>
        <ProfileContent params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProfileContent({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ username }, query] = await Promise.all([params, searchParams]);
  const profile = await getProfile(decodeURIComponent(username));
  if (!profile) notFound();

  const page = parsePage(query.page);
  const season = await getCurrentSeason();
  const [dice, ratingHistory, history, pastSeasons] = await Promise.all([
    getDiceStats(profile.id),
    getRatingHistory(profile.id, season.startedAt),
    getMatchHistory(profile.id, page),
    getSeasonHistory(profile.id),
  ]);

  const chartPoints: ChartPoint[] =
    ratingHistory.length > 0
      ? [
          { date: null, rating: ratingHistory[0].rating - ratingHistory[0].delta, delta: 0, opponent: null, result: null },
          ...ratingHistory,
        ]
      : [];

  return (
    <>
      <ProfileHeader profile={profile} season={season.number} />
      <StatsGrid profile={profile} dice={dice} />

      <Card>
        <CardHeader>
          <CardTitle>Évolution de la cote</CardTitle>
          <CardDescription>
            Un point par match classé de la saison {season.number}. Survolez la courbe ou utilisez les flèches du clavier.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RatingChart points={chartPoints} />
        </CardContent>
      </Card>

      {pastSeasons.length > 0 && <PastSeasons seasons={pastSeasons} />}

      <MatchHistory entries={history.entries} page={page} pages={history.pages} username={profile.username} />
    </>
  );
}

function PastSeasons({ seasons }: { seasons: Awaited<ReturnType<typeof getSeasonHistory>> }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Saisons précédentes</CardTitle>
        <CardDescription>Classement final de chaque saison terminée.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y text-sm" aria-label="Saisons précédentes">
          {seasons.map((s) => (
            <li key={s.seasonNumber} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
              <Link href={`/leaderboard?saison=${s.seasonNumber}`} className="font-medium hover:underline">
                Saison {s.seasonNumber}
              </Link>
              <span className="font-mono tabular-nums">#{s.rank}</span>
              <TierBadge tier={tierFor(s.rating, s.wins + s.losses)} />
              <span className="ml-auto font-mono tabular-nums">{s.rating}</span>
              <span className="text-muted-foreground tabular-nums">
                {s.wins} V / {s.losses} D
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function ProfileHeader({ profile, season }: { profile: Profile; season: number }) {
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-4">
        <Avatar className="size-16">
          {profile.image && <AvatarImage src={profile.image} alt="" />}
          <AvatarFallback className="text-lg">{profile.displayName.slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
            <span className="truncate">{profile.displayName}</span>
            <TierBadge tier={profile.tier} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {profile.rank
              ? `#${profile.rank} au classement de la saison ${season}`
              : `En placement (saison ${season}) : ${profile.matchesPlayed}/${PLACEMENT_MATCHES} matchs`}{" "}
            · Inscrit en {profile.createdAt.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}
          </p>
          {profile.suspended && <p className="text-sm text-destructive">Compte suspendu</p>}
        </div>
        <div className="text-right max-sm:basis-full max-sm:text-left">
          <p className="font-mono text-4xl font-bold tabular-nums">{Math.round(profile.rating)}</p>
          <p className="text-xs text-muted-foreground">Cote · ±{Math.round(profile.ratingDeviation * 2)}</p>
        </div>
      </CardContent>
    </Card>
  );
}

const percent = (wins: number, played: number) => (played === 0 ? "—" : `${Math.round((wins / played) * 100)} %`);

function StatsGrid({ profile, dice }: { profile: Profile; dice: DiceStats }) {
  const stats = [
    { label: "Matchs classés", value: String(profile.matchesPlayed) },
    { label: "Victoires", value: String(profile.wins) },
    { label: "Défaites", value: String(profile.losses) },
    { label: "Taux de victoire", value: percent(profile.wins, profile.matchesPlayed) },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div className="grid grid-cols-2 gap-4 md:col-span-2">
        {stats.map((s) => (
          <Card key={s.label} size="sm">
            <CardContent>
              <p className="font-mono text-2xl font-semibold tabular-nums">{s.value}</p>
              <p className="text-xs text-muted-foreground">{s.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card size="sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Dices className="size-4 text-primary" /> Le dé
          </CardTitle>
          <CardDescription className="text-xs">Taux de victoire selon le lancer de dé (le gagnant choisit qui commence).</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <DiceRow label="Dé gagné" {...dice.diceWon} />
          <DiceRow label="Dé perdu" {...dice.diceLost} />
          {dice.doubleLosses > 0 && (
            <p className="text-xs text-muted-foreground">
              {dice.doubleLosses} défaite{dice.doubleLosses > 1 ? "s" : ""} des deux joueurs (temps écoulé)
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function DiceRow({ label, wins, played }: { label: string; wins: number; played: number }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">
        <span className="font-mono font-semibold">{percent(wins, played)}</span>{" "}
        <span className="text-xs text-muted-foreground">
          ({wins}/{played})
        </span>
      </span>
    </div>
  );
}

const RESULT_STYLE: Record<MatchResult, { label: string; className: string }> = {
  WIN: { label: "Victoire", className: "border-primary/40 bg-primary/10" },
  LOSS: { label: "Défaite", className: "border-destructive/40 bg-destructive/10" },
  DOUBLE_LOSS: { label: "Défaite des deux", className: "border-destructive/40 bg-destructive/10" },
  CANCELLED: { label: "Annulé", className: "border-border" },
  DISPUTED: { label: "Litige", className: "border-orange-400/50 bg-orange-400/10" },
};

function ResultBadge({ result }: { result: MatchResult }) {
  const style = RESULT_STYLE[result];
  return (
    <span className={cn("inline-block rounded-full border px-2 py-0.5 text-xs whitespace-nowrap", style.className)}>
      {style.label}
    </span>
  );
}

function detail(entry: HistoryEntry) {
  if (entry.result === "CANCELLED") {
    return entry.cancelReason === "READY_TIMEOUT"
      ? "« Prêt » manquant"
      : entry.cancelReason === "NO_RESULT"
        ? "Aucun résultat saisi"
        : "Annulé par un admin";
  }
  if (entry.conceded) return "Abandon";
  if (entry.result === "DOUBLE_LOSS") return "Temps écoulé";
  return entry.score ?? "";
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" });

function MatchHistory({
  entries,
  page,
  pages,
  username,
}: {
  entries: HistoryEntry[];
  page: number;
  pages: number;
  username: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Historique des matchs</CardTitle>
      </CardHeader>
      <CardContent>
        {entries.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Aucun match joué pour l&apos;instant.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pr-3 max-sm:hidden">
                    Date
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    Adversaire
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    Résultat
                  </th>
                  <th scope="col" className="py-2 pr-3 max-sm:hidden">
                    Détail
                  </th>
                  <th scope="col" className="py-2 pr-3 max-sm:hidden">
                    <span className="sr-only">Dé</span>
                    <Dices aria-hidden className="size-4" />
                  </th>
                  <th scope="col" className="py-2 text-right">
                    Cote
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id} className="border-t">
                    <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground tabular-nums max-sm:hidden">
                      {formatDate(entry.date)}
                    </td>
                    <td className="py-2 pr-3">
                      {entry.opponent.username ? (
                        <Link href={`/profile/${entry.opponent.username}`} className="hover:underline">
                          {entry.opponent.displayName}
                        </Link>
                      ) : (
                        entry.opponent.displayName
                      )}
                      {/* Sur mobile, la date passe sous le nom de l'adversaire. */}
                      <span className="block text-xs text-muted-foreground tabular-nums sm:hidden">{formatDate(entry.date)}</span>
                    </td>
                    <td className="py-2 pr-3">
                      <ResultBadge result={entry.result} />
                    </td>
                    <td className="py-2 pr-3 text-muted-foreground max-sm:hidden">{detail(entry)}</td>
                    <td className="py-2 pr-3 text-xs text-muted-foreground max-sm:hidden">
                      {entry.wonDice === null ? "—" : entry.wonDice ? "Gagné" : "Perdu"}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">
                      {!entry.ranked ? (
                        <span className="text-xs text-muted-foreground">Non classé</span>
                      ) : entry.ratingDelta === null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <span className={entry.ratingDelta >= 0 ? "text-primary" : "text-destructive"}>
                          {entry.ratingDelta >= 0 ? "+" : "−"}
                          {Math.abs(entry.ratingDelta)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <nav aria-label="Pagination de l'historique" className="mt-4 flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              Page {page} / {pages}
            </span>
            <div className="flex gap-2">
              {page > 1 && (
                <Link
                  href={`/profile/${username}?page=${page - 1}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Plus récents
                </Link>
              )}
              {page < pages && (
                <Link
                  href={`/profile/${username}?page=${page + 1}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Plus anciens
                </Link>
              )}
            </div>
          </nav>
        )}
      </CardContent>
    </Card>
  );
}
