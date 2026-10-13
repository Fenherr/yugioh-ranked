import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { MatchRoom } from "./match-room";

export const metadata: Metadata = { title: "Duel" };

export default function MatchPage({ params }: PageProps<"/match/[id]">) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <MatchGate params={params} />
      </Suspense>
    </div>
  );
}

async function MatchGate({ params }: { params: PageProps<"/match/[id]">["params"] }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  return <MatchRoom matchId={id} userId={user.id} />;
}
