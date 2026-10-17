import { prisma } from "@ygo/db";
import { canModerate, GAMES } from "@ygo/shared";
import { Gavel } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/i18n/server";
import { requireJudge } from "@/lib/session";
import { JudgeDashboard } from "./judge-dashboard";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("judge.title") };
}

export default async function JudgePage() {
  const t = await getT();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Gavel className="size-6 text-primary" /> {t("judge.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("judge.intro")}</p>
      </div>
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-muted" />}>
        <Gate />
      </Suspense>
    </div>
  );
}

async function Gate() {
  const user = await requireJudge();
  const { judgeGames } = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { judgeGames: true } });
  // Liste vide en base = tous les jeux.
  return (
    <JudgeDashboard userId={user.id} games={judgeGames.length === 0 ? [...GAMES] : judgeGames} canModerate={canModerate(user.role)} />
  );
}
