import { Eye } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/i18n/server";
import { requireUser } from "@/lib/session";
import { WatchList } from "./watch-list";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("watch.title") };
}

export default async function WatchPage() {
  const t = await getT();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Eye className="size-6 text-primary" /> {t("watch.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("watch.intro")}</p>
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
