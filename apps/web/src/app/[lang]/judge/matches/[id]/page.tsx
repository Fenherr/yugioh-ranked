import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/i18n/server";
import { requireJudge } from "@/lib/session";
import { JudgeRoom } from "./judge-room";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("judge.room.metaTitle") };
}

type Props = PageProps<"/[lang]/judge/matches/[id]">;

export default function JudgeMatchPage({ params }: Props) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <Gate params={params} />
      </Suspense>
    </div>
  );
}

async function Gate({ params }: { params: Props["params"] }) {
  const [{ id }, user] = await Promise.all([params, requireJudge()]);
  return <JudgeRoom matchId={id} userId={user.id} isAdmin={user.role === "admin"} />;
}
