import { type DuelFormatId, PLACEMENT_MATCHES, TIERS, type TierName } from "@ygo/shared";
import { Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { TierBadge } from "@/components/tier-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentSeason, getPastSeasons, getSeasonStandings } from "@/lib/seasons";
import { getT } from "@/i18n/server";
import { getGameAndFormat } from "@/lib/game-server";
import { formatLabel } from "@/lib/format-label";
import { getSession } from "@/lib/session";
import { getFormatStats, getLeaderboard, parsePage, parseTier } from "@/lib/stats";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("nav.leaderboard") };
}

export default async function LeaderboardPage({ searchParams }: PageProps<"/[lang]/leaderboard">) {
  const t = await getT();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Trophy className="size-6 text-primary" /> {t("nav.leaderboard")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("leaderboard.intro", { count: PLACEMENT_MATCHES })}
        </p>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <Leaderboard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Leaderboard({ searchParams }: { searchParams: PageProps<"/[lang]/leaderboard">["searchParams"] }) {
  const params = await searchParams;
  const t = await getT();
  // Un classement par format ; Commander se joue toujours en non classé.
  const { format } = await getGameAndFormat();
  if (format === "MTG_COMMANDER") {
    return <p className="rounded-xl border p-10 text-center text-sm text-muted-foreground">{t("leaderboard.commanderNotice")}</p>;
  }
  const page = parsePage(params.page);
  const [current, past] = await Promise.all([getCurrentSeason(format), getPastSeasons(format)]);
  const requested = Number.parseInt(String(params.saison ?? ""), 10);
  const archived = past.some((s) => s.number === requested) ? requested : null;

  const seasons = (
    <nav aria-label={t("leaderboard.seasons")} className="flex flex-wrap items-center gap-2 text-sm">
      <span className="mr-1 font-medium">{formatLabel(t, format)}</span>
      <FilterLink href="/leaderboard" active={archived === null}>
        {t("leaderboard.currentSeason", { number: current.number })}
      </FilterLink>
      {past.map((s) => (
        <FilterLink key={s.number} href={`/leaderboard?saison=${s.number}`} active={archived === s.number}>
          {t("leaderboard.season", { number: s.number })}
        </FilterLink>
      ))}
    </nav>
  );

  if (archived !== null) {
    return (
      <>
        {seasons}
        <ArchivedSeason format={format} number={archived} page={page} />
      </>
    );
  }

  const tier = parseTier(params.tier);
  const [{ rows, pages, total }, session] = await Promise.all([getLeaderboard(format, page, tier), getSession()]);

  const href = (next: { tier?: TierName | null; page?: number }) => {
    const query = new URLSearchParams();
    const t = next.tier === undefined ? tier : next.tier;
    if (t) query.set("tier", t);
    if ((next.page ?? 1) > 1) query.set("page", String(next.page));
    const qs = query.toString();
    return qs ? `/leaderboard?${qs}` : "/leaderboard";
  };

  return (
    <>
      {seasons}
      {session?.user.username && <MyPosition userId={session.user.id} username={session.user.username} format={format} />}

      <nav aria-label={t("leaderboard.filter")} className="flex flex-wrap gap-2">
        <FilterLink href={href({ tier: null })} active={tier === null}>
          {t("leaderboard.all")}
        </FilterLink>
        {[...TIERS].reverse().map((entry) => (
          <FilterLink key={entry.name} href={href({ tier: entry.name })} active={tier === entry.name}>
            {t(`tiers.${entry.name}`)}
          </FilterLink>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="rounded-xl border p-10 text-center text-sm text-muted-foreground">
          {tier ? t("leaderboard.emptyTier", { tier: t(`tiers.${tier}`) }) : t("leaderboard.empty")}
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="w-14 px-3 py-2 text-right">
                  #
                </th>
                <th scope="col" className="px-3 py-2">
                  {t("leaderboard.player")}
                </th>
                <th scope="col" className="px-3 py-2 max-sm:hidden">
                  {t("leaderboard.tier")}
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  {t("leaderboard.rating")}
                </th>
                <th scope="col" className="px-3 py-2 text-right max-sm:hidden">
                  {t("leaderboard.winLoss")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isMe = row.username === session?.user.username;
                return (
                  <tr key={row.username} className={cn("border-t", isMe && "bg-primary/10")}>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">{row.rank}</td>
                    <td className="px-3 py-2">
                      <Link href={`/profile/${row.username}`} className="flex items-center gap-2 hover:underline">
                        <Avatar className="size-6">
                          {row.image && <AvatarImage src={row.image} alt="" />}
                          <AvatarFallback className="text-[10px]">{row.displayName.slice(0, 2).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <span className="truncate font-medium">{row.displayName}</span>
                      </Link>
                    </td>
                    <td className="px-3 py-2 max-sm:hidden">
                      <TierBadge tier={row.tier} />
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{row.rating}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground max-sm:hidden">
                      {row.wins} / {row.losses}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label={t("common.pagination")} className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {t("leaderboard.page", { page, pages, total })}
          </span>
          <div className="flex gap-2">
            {page > 1 && (
              <Link href={href({ page: page - 1 })} className={buttonVariants({ variant: "outline", size: "sm" })}>
                {t("common.previous")}
              </Link>
            )}
            {page < pages && (
              <Link href={href({ page: page + 1 })} className={buttonVariants({ variant: "outline", size: "sm" })}>
                {t("common.next")}
              </Link>
            )}
          </div>
        </nav>
      )}
    </>
  );
}

async function ArchivedSeason({ format, number, page }: { format: DuelFormatId; number: number; page: number }) {
  const data = await getSeasonStandings(format, number, page);
  if (!data) return null;
  const t = await getT();
  const { season, rows, pages, total } = data;
  const day = (date: Date) => date.toLocaleDateString(t.intl, { day: "numeric", month: "long", year: "numeric" });
  const href = (p: number) => (p > 1 ? `/leaderboard?saison=${number}&page=${p}` : `/leaderboard?saison=${number}`);

  return (
    <>
      <p className="text-sm text-muted-foreground">
        {t("leaderboard.archiveIntro", { number, from: day(season.startedAt), to: day(season.endedAt!) })}
      </p>
      {rows.length === 0 ? (
        <p className="rounded-xl border p-10 text-center text-sm text-muted-foreground">{t("leaderboard.archiveEmpty")}</p>
      ) : (
        <div className="overflow-hidden rounded-xl border">
          <table className="w-full text-sm" aria-label={t("leaderboard.archiveTable", { number })}>
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="w-14 px-3 py-2 text-right">
                  #
                </th>
                <th scope="col" className="px-3 py-2">
                  {t("leaderboard.player")}
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  {t("leaderboard.finalRating")}
                </th>
                <th scope="col" className="px-3 py-2 text-right max-sm:hidden">
                  {t("leaderboard.winLoss")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.rank}-${index}`} className="border-t">
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">{row.rank}</td>
                  <td className="px-3 py-2">
                    {row.username ? (
                      <Link href={`/profile/${row.username}`} className="font-medium hover:underline">
                        {row.displayName}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">{row.displayName}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{row.rating}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground max-sm:hidden">
                    {row.wins} / {row.losses}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav aria-label={t("common.pagination")} className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {t("leaderboard.page", { page, pages, total })}
          </span>
          <div className="flex gap-2">
            {page > 1 && (
              <Link href={href(page - 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
                {t("common.previous")}
              </Link>
            )}
            {page < pages && (
              <Link href={href(page + 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
                {t("common.next")}
              </Link>
            )}
          </div>
        </nav>
      )}
    </>
  );
}

function FilterLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-full border px-3 py-1 text-sm transition-colors hover:bg-muted",
        active && "border-primary bg-primary/10 text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

async function MyPosition({ userId, username, format }: { userId: string; username: string; format: DuelFormatId }) {
  const me = await getFormatStats(userId, format);
  const { rank } = me;
  const t = await getT();
  return (
    <Link
      href={`/profile/${username}`}
      className="flex items-center justify-between rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm hover:bg-primary/10"
    >
      <span>{t("leaderboard.myPosition")}</span>
      <span className="font-mono font-semibold tabular-nums">
        {rank
          ? `#${rank} · ${Math.round(me.rating)}`
          : t("leaderboard.placement", { played: me.matchesPlayed, total: PLACEMENT_MATCHES })}
      </span>
    </Link>
  );
}
