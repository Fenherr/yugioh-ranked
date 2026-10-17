import { DUEL_FORMATS, type DuelFormatId, isDuelFormat, PLACEMENT_MATCHES, tierFor } from "@ygo/shared";
import { Dices, Lock } from "lucide-react";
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
  canViewDetails,
  type DiceStats,
  type FormatStats,
  getFormatStats,
  getDiceStats,
  getMatchHistory,
  getProfile,
  getCommanderStats,
  getRatingHistory,
  type HistoryEntry,
  type MatchResult,
  parsePage,
  type Profile,
} from "@/lib/stats";
import { getT } from "@/i18n/server";
import { getCurrentSeason, getSeasonHistory } from "@/lib/seasons";
import { formatLabel } from "@/lib/format-label";
import { getGameAndFormat } from "@/lib/game-server";
import { getSession } from "@/lib/session";
import { cn } from "@/lib/utils";

type Props = PageProps<"/[lang]/profile/[username]">;
type T = Awaited<ReturnType<typeof getT>>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  const [profile, t] = await Promise.all([getProfile(decodeURIComponent(username)), getT()]);
  return { title: profile ? t("profile.metaTitle", { name: profile.displayName }) : t("profile.notFound.title") };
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
  // Format des statistiques : celui demandé (?format=), sinon celui de l'en-tête s'il est classé.
  const { format: headerFormat } = await getGameAndFormat();
  const format: DuelFormatId = isDuelFormat(query.format) ? query.format : isDuelFormat(headerFormat) ? headerFormat : "YGO_STANDARD";
  const [t, season, session, stats] = await Promise.all([getT(), getCurrentSeason(format), getSession(), getFormatStats(profile.id, format)]);

  if (!(await canViewDetails(profile, session?.user ?? null))) {
    return (
      <>
        <ProfileHeader profile={profile} season={season.number} stats={stats} format={format} />
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="size-4 text-muted-foreground" /> {t("profile.private.title")}
            </CardTitle>
            <CardDescription>{t("profile.private.text")}</CardDescription>
          </CardHeader>
        </Card>
      </>
    );
  }

  const [dice, ratingHistory, history, pastSeasons, commander] = await Promise.all([
    getDiceStats(profile.id, format),
    getRatingHistory(profile.id, format, season.startedAt),
    getMatchHistory(profile.id, page),
    getSeasonHistory(profile.id, format),
    getCommanderStats(profile.id),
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
      <ProfileHeader profile={profile} season={season.number} stats={stats} format={format} />
      <nav aria-label={t("profile.formats")} className="flex flex-wrap gap-2 text-sm">
        {DUEL_FORMATS.map((f) => (
          <Link
            key={f}
            href={`/profile/${profile.username}?format=${f}`}
            aria-current={f === format ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 hover:bg-muted", f === format && "border-primary bg-primary/10")}
          >
            {formatLabel(t, f)}
          </Link>
        ))}
      </nav>
      {profile.profilePrivate && session?.user.id === profile.id && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Lock className="size-3.5" /> {t("profile.private.own")}
        </p>
      )}
      <StatsGrid stats={stats} dice={dice} />

      <Card>
        <CardHeader>
          <CardTitle>{t("profile.chartTitle")}</CardTitle>
          <CardDescription>{t("profile.chartText", { number: season.number })}</CardDescription>
        </CardHeader>
        <CardContent>
          <RatingChart points={chartPoints} />
        </CardContent>
      </Card>

      {pastSeasons.length > 0 && <PastSeasons seasons={pastSeasons} />}

      {commander.played > 0 && (
        <Card size="sm">
          <CardHeader>
            <CardTitle className="text-sm">{formatLabel(t, "MTG_COMMANDER")}</CardTitle>
            <CardDescription className="text-xs">{t("profile.commanderText")}</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-8 text-sm">
            <span>
              <strong className="font-mono text-xl tabular-nums">{commander.played}</strong>{" "}
              <span className="text-muted-foreground">{t("play.commanderPlayed")}</span>
            </span>
            <span>
              <strong className="font-mono text-xl tabular-nums">{commander.wins}</strong>{" "}
              <span className="text-muted-foreground">{t("play.wins")}</span>
            </span>
          </CardContent>
        </Card>
      )}

      <MatchHistory entries={history.entries} page={page} pages={history.pages} username={profile.username} />
    </>
  );
}

async function PastSeasons({ seasons }: { seasons: Awaited<ReturnType<typeof getSeasonHistory>> }) {
  const t = await getT();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("profile.pastSeasons")}</CardTitle>
        <CardDescription>{t("profile.pastSeasonsText")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y text-sm" aria-label={t("profile.pastSeasons")}>
          {seasons.map((s) => (
            <li key={s.seasonNumber} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
              <Link href={`/leaderboard?saison=${s.seasonNumber}`} className="font-medium hover:underline">
                {t("leaderboard.season", { number: s.seasonNumber })}
              </Link>
              <span className="font-mono tabular-nums">#{s.rank}</span>
              <TierBadge tier={tierFor(s.rating, s.wins + s.losses)} />
              <span className="ml-auto font-mono tabular-nums">{s.rating}</span>
              <span className="text-muted-foreground tabular-nums">
                {t("profile.winLoss", { wins: s.wins, losses: s.losses })}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

async function ProfileHeader({ profile, season, stats, format }: { profile: Profile; season: number; stats: FormatStats; format: DuelFormatId }) {
  const t = await getT();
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
            <TierBadge tier={stats.tier} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {formatLabel(t, format)} ·{" "}
            {stats.rank
              ? t("profile.rank", { rank: stats.rank, season })
              : t("profile.placement", { season, played: stats.matchesPlayed, total: PLACEMENT_MATCHES })}{" "}
            · {t("profile.joined", { date: profile.createdAt.toLocaleDateString(t.intl, { month: "long", year: "numeric" }) })}
          </p>
          {profile.suspended && <p className="text-sm text-destructive">{t("profile.suspended")}</p>}
        </div>
        <div className="text-right max-sm:basis-full max-sm:text-left">
          <p className="font-mono text-4xl font-bold tabular-nums">{Math.round(stats.rating)}</p>
          <p className="text-xs text-muted-foreground">{t("play.rating")} · ±{Math.round(stats.ratingDeviation * 2)}</p>
        </div>
      </CardContent>
    </Card>
  );
}

const percent = (t: T, wins: number, played: number) =>
  played === 0 ? "—" : (wins / played).toLocaleString(t.intl, { style: "percent" });

async function StatsGrid({ stats: format, dice }: { stats: FormatStats; dice: DiceStats }) {
  const t = await getT();
  const stats = [
    { label: t("profile.rankedMatches"), value: String(format.matchesPlayed) },
    { label: t("play.wins"), value: String(format.wins) },
    { label: t("play.losses"), value: String(format.losses) },
    { label: t("profile.winRate"), value: percent(t, format.wins, format.matchesPlayed) },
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
            <Dices className="size-4 text-primary" /> {t("profile.dice")}
          </CardTitle>
          <CardDescription className="text-xs">{t("profile.diceText")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <DiceRow t={t} label={t("profile.diceWon")} {...dice.diceWon} />
          <DiceRow t={t} label={t("profile.diceLost")} {...dice.diceLost} />
          {dice.doubleLosses > 0 && (
            <p className="text-xs text-muted-foreground">
              {t("profile.doubleLosses", { count: dice.doubleLosses })}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function DiceRow({ t, label, wins, played }: { t: T; label: string; wins: number; played: number }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">
        <span className="font-mono font-semibold">{percent(t, wins, played)}</span>{" "}
        <span className="text-xs text-muted-foreground">
          ({wins}/{played})
        </span>
      </span>
    </div>
  );
}

const RESULT_STYLE: Record<MatchResult, string> = {
  WIN: "border-primary/40 bg-primary/10",
  LOSS: "border-destructive/40 bg-destructive/10",
  DOUBLE_LOSS: "border-destructive/40 bg-destructive/10",
  DRAW: "border-border bg-muted",
  CANCELLED: "border-border",
  DISPUTED: "border-orange-400/50 bg-orange-400/10",
};

function ResultBadge({ t, result }: { t: T; result: MatchResult }) {
  return (
    <span className={cn("inline-block rounded-full border px-2 py-0.5 text-xs whitespace-nowrap", RESULT_STYLE[result])}>
      {t(`results.${result}`)}
    </span>
  );
}

function detail(t: T, entry: HistoryEntry) {
  if (entry.result === "CANCELLED") {
    return entry.cancelReason === "READY_TIMEOUT"
      ? t("profile.history.readyMissing")
      : entry.cancelReason === "NO_RESULT"
        ? t("profile.history.noResult")
        : t("profile.history.adminCancelled");
  }
  if (entry.conceded) return t("profile.history.conceded");
  if (entry.result === "DOUBLE_LOSS") return t("match.resultEntry.timeUp");
  return entry.score ?? "";
}

const formatDate = (t: T, iso: string) =>
  new Date(iso).toLocaleDateString(t.intl, { day: "2-digit", month: "2-digit", year: "2-digit" });

async function MatchHistory({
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
  const t = await getT();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("profile.history.title")}</CardTitle>
      </CardHeader>
      <CardContent>
        {entries.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("profile.history.empty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pr-3 max-sm:hidden">
                    {t("profile.history.date")}
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    {t("profile.history.opponent")}
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    {t("profile.history.result")}
                  </th>
                  <th scope="col" className="py-2 pr-3 max-sm:hidden">
                    {t("profile.history.detail")}
                  </th>
                  <th scope="col" className="py-2 pr-3 max-sm:hidden">
                    <span className="sr-only">{t("profile.history.dice")}</span>
                    <Dices aria-hidden className="size-4" />
                  </th>
                  <th scope="col" className="py-2 text-right">
                    {t("leaderboard.rating")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id} className="border-t">
                    <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground tabular-nums max-sm:hidden">
                      {formatDate(t, entry.date)}
                    </td>
                    <td className="py-2 pr-3">
                      {entry.format !== "YGO_STANDARD" && (
                        <span className="mr-1.5 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">{formatLabel(t, entry.format)}</span>
                      )}
                      {entry.opponents.map((opponent, i) => (
                        <span key={i}>
                          {i > 0 && ", "}
                          {opponent.username ? (
                            <Link href={`/profile/${opponent.username}`} className="hover:underline">
                              {opponent.displayName}
                            </Link>
                          ) : (
                            opponent.displayName
                          )}
                        </span>
                      ))}
                      {/* Sur mobile, la date passe sous le nom de l'adversaire. */}
                      <span className="block text-xs text-muted-foreground tabular-nums sm:hidden">{formatDate(t, entry.date)}</span>
                    </td>
                    <td className="py-2 pr-3">
                      <ResultBadge t={t} result={entry.result} />
                    </td>
                    <td className="py-2 pr-3 text-muted-foreground max-sm:hidden">{detail(t, entry)}</td>
                    <td className="py-2 pr-3 text-xs text-muted-foreground max-sm:hidden">
                      {entry.wonDice === null ? "—" : entry.wonDice ? t("profile.history.won") : t("profile.history.lost")}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums">
                      {!entry.ranked ? (
                        <span className="text-xs text-muted-foreground">{t("watch.unranked")}</span>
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
          <nav aria-label={t("profile.history.pagination")} className="mt-4 flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              {t("profile.history.page", { page, pages })}
            </span>
            <div className="flex gap-2">
              {page > 1 && (
                <Link
                  href={`/profile/${username}?page=${page - 1}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  {t("profile.history.newer")}
                </Link>
              )}
              {page < pages && (
                <Link
                  href={`/profile/${username}?page=${page + 1}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  {t("profile.history.older")}
                </Link>
              )}
            </div>
          </nav>
        )}
      </CardContent>
    </Card>
  );
}
