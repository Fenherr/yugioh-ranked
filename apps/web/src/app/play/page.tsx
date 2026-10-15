import { prisma } from "@ygo/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PLACEMENT_MATCHES, tierFor } from "@ygo/shared";
import Link from "next/link";
import { TierBadge } from "@/components/tier-badge";
import { requireUser } from "@/lib/session";
import { getRank } from "@/lib/stats";
import { QueuePanel } from "./queue-panel";

export const metadata: Metadata = { title: "Jouer" };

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
          <CardDescription>Duelliste{rank ? ` · #${rank} au classement` : ""}</CardDescription>
          <CardTitle className="flex flex-wrap items-center gap-3 text-2xl">
            {player.displayUsername ?? player.username}
            <TierBadge tier={tier} />
            <Link href={`/profile/${player.username}`} className="ml-auto text-sm font-normal text-primary hover:underline">
              Voir mon profil
            </Link>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-3 gap-4 text-center">
          <Stat label="Cote" value={Math.round(player.rating)} />
          <Stat label="Victoires" value={player.wins} />
          <Stat label="Défaites" value={player.losses} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Chercher un duel</CardTitle>
          <CardDescription>
            Bo3, 50 minutes, contre un adversaire de votre niveau. Le duel non classé ne fait ni gagner ni perdre de
            points.
            {placementLeft > 0 &&
              ` Encore ${placementLeft} match${placementLeft > 1 ? "s" : ""} classé${placementLeft > 1 ? "s" : ""} de placement avant d'obtenir votre rang.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QueuePanel />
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
