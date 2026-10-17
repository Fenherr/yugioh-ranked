import { FORMATS, GAME_FORMATS, GENESYS_POINT_CAP, isFormat } from "@ygo/shared";
import { Ban } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getT } from "@/i18n/server";
import type { BanlistChanges } from "@/lib/banlist-parse";
import { getBanlist, recentChanges } from "@/lib/banlists";
import { formatLabel } from "@/lib/format-label";
import { getGameAndFormat } from "@/lib/game-server";
import { cn } from "@/lib/utils";
import { BanlistView } from "./banlist-view";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("banlist.title") };
}

type Props = PageProps<"/[lang]/banlist">;

/** Banlist de chaque format du jeu choisi, toujours à jour (sources officielles, mises en cache). */
export default async function BanlistPage({ searchParams }: Props) {
  const t = await getT();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Ban className="size-6 text-primary" /> {t("banlist.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("banlist.intro")}</p>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Content({ searchParams }: Pick<Props, "searchParams">) {
  const [t, query, { game, format: headerFormat }] = await Promise.all([getT(), searchParams, getGameAndFormat()]);
  // Format demandé (?format=) s'il appartient au jeu choisi, sinon celui de l'en-tête.
  const format = isFormat(query.format) && FORMATS[query.format].game === game ? query.format : headerFormat;

  let list: Awaited<ReturnType<typeof getBanlist>> | null = null;
  let changes: BanlistChanges = { fresh: [], freed: [] };
  try {
    list = await getBanlist(format);
    changes = await recentChanges(list);
  } catch (error) {
    console.error("Banlist indisponible", error);
  }

  return (
    <>
      <nav aria-label={t("banlist.formats")} className="flex flex-wrap gap-2 text-sm">
        {GAME_FORMATS[game].map((f) => (
          <Link
            key={f}
            href={`/banlist?format=${f}`}
            aria-current={f === format ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 hover:bg-muted", f === format && "border-primary bg-primary/10")}
          >
            {formatLabel(t, f)}
          </Link>
        ))}
      </nav>

      <section className="flex flex-col gap-2 rounded-xl border bg-card p-4 text-sm">
        <h2 className="text-lg font-semibold">{formatLabel(t, format)}</h2>
        <p className="text-muted-foreground">{t(`formatRules.${format}`)}</p>
        <p>{t(`banlist.details.${format}`, { cap: GENESYS_POINT_CAP })}</p>
      </section>

      {list ? (
        <BanlistView
          list={list}
          changes={changes}
          updated={
            format === "YGO_EDISON"
              ? t("banlist.frozen")
              : t("banlist.updated", { date: new Date(list.fetchedAt).toLocaleString(t.intl, { dateStyle: "long", timeStyle: "short" }) })
          }
        />
      ) : (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
          {t("banlist.unavailable")}
        </p>
      )}
    </>
  );
}
