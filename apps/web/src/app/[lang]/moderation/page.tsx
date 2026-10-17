import { prisma } from "@ygo/db";
import { GAMES } from "@ygo/shared";
import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/i18n/server";
import { requireModerator } from "@/lib/session";
import { JudgeGamesTable } from "./judge-games-table";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("moderation.title") };
}

/** Modération (modérateurs et admin) : jeux arbitrés par chaque judge. */
export default async function ModerationPage() {
  const t = await getT();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <ShieldCheck className="size-6 text-primary" /> {t("moderation.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("moderation.intro")}</p>
      </div>
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-muted" />}>
        <Judges />
      </Suspense>
    </div>
  );
}

async function Judges() {
  await requireModerator();
  const judges = await prisma.user.findMany({
    where: { role: { in: ["judge", "moderator", "admin"] }, username: { not: null } },
    select: { id: true, username: true, displayUsername: true, image: true, role: true, judgeGames: true },
    orderBy: { username: "asc" },
  });
  return (
    <JudgeGamesTable
      judges={judges.map((j) => ({
        id: j.id,
        name: j.displayUsername ?? j.username ?? "?",
        image: j.image,
        role: j.role as "judge" | "moderator" | "admin",
        // Liste vide en base = tous les jeux.
        games: j.judgeGames.length === 0 ? [...GAMES] : j.judgeGames,
      }))}
    />
  );
}
