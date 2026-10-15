import { Eye } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { WatchList } from "./watch-list";

export const metadata: Metadata = { title: "Matchs en direct" };

export default function WatchPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Eye className="size-6 text-primary" /> Matchs en direct
        </h1>
        <p className="text-sm text-muted-foreground">
          Regardez les duels en cours, terrains et voix des joueurs compris. En spectateur, vous n&apos;avez ni micro ni
          chat : les joueurs ne vous entendent pas. Seuls les matchs dont les deux joueurs acceptent les spectateurs
          apparaissent ici.
        </p>
      </div>
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-muted" />}>
        <Gate />
      </Suspense>
    </div>
  );
}

async function Gate() {
  await requireUser();
  return <WatchList />;
}
