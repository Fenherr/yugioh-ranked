import { prisma } from "@ygo/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type DuelFormatId, PLACEMENT_MATCHES } from "@ygo/shared";
import Link from "next/link";
import { TierBadge } from "@/components/tier-badge";
import { getT } from "@/i18n/server";
import { formatLabel } from "@/lib/format-label";
import { getGameAndFormat } from "@/lib/game-server";
import { requireUser } from "@/lib/session";
import { getCommanderStats, getFormatStats } from "@/lib/stats";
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
  const { format } = await getGameAndFormat();
  if (format === "MTG_COMMANDER") return <CommanderDashboard userId={sessionUser.id} />;
  return <DuelDashboard userId={sessionUser.id} format={format} />;
}

/** Format 1 contre 1 (Bo3 en 50 minutes) : cote, palier et rang dans ce format, puis recherche classée ou non. */
async function DuelDashboard({ userId, format }: { userId: string; format: DuelFormatId }) {
  const t = await getT();
  const [player, stats] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { displayUsername: true, username: true } }),
    getFormatStats(userId, format),
  ]);
  const { tier, rank } = stats;
  const placementLeft = Math.max(0, PLACEMENT_MATCHES - stats.matchesPlayed);

  return (
    <>
      <Card>
        <CardHeader>
          <CardDescription>
            {formatLabel(t, format)} · {rank ? t("play.duelistRank", { rank }) : t("play.duelist")}
          </CardDescription>
          <CardTitle className="flex flex-wrap items-center gap-3 text-2xl">
            {player.displayUsername ?? player.username}
            <TierBadge tier={tier} />
            <Link href={`/profile/${player.username}`} className="ml-auto text-sm font-normal text-primary hover:underline">
              {t("play.viewProfile")}
            </Link>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-3 gap-4 text-center">
          <Stat label={t("play.rating")} value={Math.round(stats.rating)} />
          <Stat label={t("play.wins")} value={stats.wins} />
          <Stat label={t("play.losses")} value={stats.losses} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("play.findTitle")}</CardTitle>
          <CardDescription>
            {t(`formatRules.${format}`)} {t("play.findText")}
            {placementLeft > 0 && ` ${t("play.placementLeft", { count: placementLeft })}`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QueuePanel format={format} />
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
          <CardDescription>{formatLabel(t, "MTG_COMMANDER")}</CardDescription>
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
          <QueuePanel format="MTG_COMMANDER" />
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
