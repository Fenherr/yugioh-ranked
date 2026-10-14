import { Gavel } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { requireJudge } from "@/lib/session";
import { JudgeDashboard } from "./judge-dashboard";

export const metadata: Metadata = { title: "Appels aux judges" };

export default function JudgePage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Gavel className="size-6 text-primary" /> Appels aux judges
        </h1>
        <p className="text-sm text-muted-foreground">
          La liste se met à jour en direct. Prenez un appel pour rejoindre le match : vous verrez les deux terrains et
          pourrez échanger avec les joueurs.
        </p>
      </div>
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-muted" />}>
        <Gate />
      </Suspense>
    </div>
  );
}

async function Gate() {
  const user = await requireJudge();
  return <JudgeDashboard userId={user.id} />;
}
