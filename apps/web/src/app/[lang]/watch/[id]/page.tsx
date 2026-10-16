import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/i18n/server";
import { requireUser } from "@/lib/session";
import { SpectatorRoom } from "./spectator-room";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("watch.metaMatch") };
}

type Props = PageProps<"/[lang]/watch/[id]">;

export default function WatchMatchPage({ params }: Props) {
  return (
    // Pleine largeur (jusqu'à 1800 px) : les deux caméras sont aussi grandes que possible côte à côte.
    <div className="mx-auto flex w-full max-w-[112rem] flex-col gap-6 px-4 py-8">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <Gate params={params} />
      </Suspense>
    </div>
  );
}

async function Gate({ params }: { params: Props["params"] }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  return <SpectatorRoom matchId={id} userId={user.id} />;
}
