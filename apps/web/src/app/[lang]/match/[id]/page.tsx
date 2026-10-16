import { prisma } from "@ygo/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/i18n/server";
import { requireUser } from "@/lib/session";
import { MatchRoom } from "./match-room";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("match.metaTitle") };
}

export default function MatchPage({ params }: PageProps<"/[lang]/match/[id]">) {
  return (
    // Pleine largeur (jusqu'à 1800 px) : les caméras aussi grandes que possible.
    <div className="mx-auto flex w-full max-w-[112rem] flex-col gap-6 px-4 py-8">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <MatchGate params={params} />
      </Suspense>
    </div>
  );
}

async function MatchGate({ params }: { params: PageProps<"/[lang]/match/[id]">["params"] }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const { equalCameraSize } = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { equalCameraSize: true } });
  return <MatchRoom matchId={id} userId={user.id} equalCameras={equalCameraSize} />;
}
