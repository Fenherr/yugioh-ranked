import { prisma } from "@ygo/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PLACEMENT_MATCHES, tierFor } from "@ygo/shared";
import Link from "next/link";
import { TierBadge } from "@/components/tier-badge";
import { getT } from "@/i18n/server";
import { getGame } from "@/lib/game-server";
import { requireUser } from "@/lib/session";
import { getCommanderStats, getRank } from "@/lib/stats";
import { QueuePanel } from "./queue-panel";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("nav.play") };
}

export default function PlayPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
        <PlayerDashboard />
      </Suspense>
    </div>
  );
}

async function PlayerDashboard() {
  const sessionUser = await requireUser();
  const [t, game] = await Promise.all([getT(), getGame()]);
  if (game === "MTG_COMMANDER") return <CommanderDashboard userId={sessionUser.id} />;
  const player = await prisma.user.findUniqueOrThrow({
    where: { id: sessionUser.id },
    select: { displayUsername: true, username: true, rating: true, matchesPlayed: true, wins: true, losses: true },
  });
  const tier = tierFor(player.rating, player.matchesPlayed);
  const rank = await getRank(player);
  const placementLeft = Math.max(0, PLACEMENT_MATCHES - player.matchesPlayed);

  return (
    <>
      <Card>
        <CardHeader>
          <CardDescription>{rank ? t("play.duelistRank", { rank }) : t("play.duelist")}</CardDescription>
          <CardTitle className="flex flex-wrap items-center gap-3 text-2xl">
            {player.displayUsername ?? player.username}
            <TierBadge tier={tier} />
            <Link href={`/profile/${player.username}`} className="ml-auto text-sm font-normal text-primary hover:underline">
              {t("play.viewProfile")}
            </Link>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-3 gap-4 text-center">
          <Stat label={t("play.rating")} value={Math.round(player.rating)} />
          <Stat label={t("play.wins")} value={player.wins} />
          <Stat label={t("play.losses")} value={player.losses} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("play.findTitle")}</CardTitle>
          <CardDescription>
            {t("play.findText")}
            {placementLeft > 0 && ` ${t("play.placementLeft", { count: placementLeft })}`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QueuePanel />
        </CardContent>
      </Card>
    </>
  );
}

/** Magic : Commander — jamais classé : parties jouées, victoires, et recherche d'une partie à 2, 3 ou 4. */
async function CommanderDashboard({ userId }: { userId: string }) {
  const t = await getT();
  const [player, stats] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { displayUsername: true, username: true } }),
    getCommanderStats(userId),
  ]);
  return (
    <>
      <Card>
        <CardHeader>
          <CardDescription>{t("games.MTG_COMMANDER")}</CardDescription>
          <CardTitle className="flex flex-wrap items-center gap-3 text-2xl">
            {player.displayUsername ?? player.username}
            <Link href={`/profile/${player.username}`} className="ml-auto text-sm font-normal text-primary hover:underline">
              {t("play.viewProfile")}
            </Link>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 text-center">
          <Stat label={t("play.commanderPlayed")} value={stats.played} />
          <Stat label={t("play.wins")} value={stats.wins} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("play.commanderTitle")}</CardTitle>
          <CardDescription>{t("play.commanderText")}</CardDescription>
        </CardHeader>
        <CardContent>
          <QueuePanel game="MTG_COMMANDER" />
        </CardContent>
      </Card>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}
