"use client";

import { type LiveMatchSummary, MAX_SPECTATORS, PLACEMENT_MATCHES, tierFor } from "@ygo/shared";
import { Clock, Eye, Loader2, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { TierBadge } from "@/components/tier-badge";
import { buttonVariants } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { useFormat } from "@/lib/game";
import { formatCountdown, useServerClock, useSocket } from "@/lib/realtime";
import { formatLabel } from "@/lib/format-label";
import { cn } from "@/lib/utils";

const REFRESH_MS = 10_000;

type Sort = "rating" | "time";

export function WatchList() {
  const t = useT();
  const { socket, connected } = useSocket();
  const [matches, setMatches] = useState<LiveMatchSummary[] | null>(null);
  const [sort, setSort] = useState<Sort>("rating");
  const now = useServerClock(0);
  // Seulement les matchs du format choisi dans l'en-tête.
  const format = useFormat();

  useEffect(() => {
    if (!connected) return;
    const load = () =>
      socket.emit("watch:list", (response) => {
        if (response.ok) setMatches(response.data);
      });
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => clearInterval(id);
  }, [socket, connected]);

  if (!matches) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t("common.loading")}
      </div>
    );
  }
  const shown = matches.filter((m) => m.format === format);
  if (shown.length === 0) {
    return <p className="rounded-xl border p-10 text-center text-sm text-muted-foreground">{t("watch.none")}</p>;
  }

  // Temps restant au chrono ; les matchs pas encore commencés passent en dernier dans le tri par temps.
  const remaining = (m: LiveMatchSummary) => (m.endsAt ? Math.max(0, new Date(m.endsAt).getTime() - now) : null);
  const sorted =
    sort === "rating" || format === "MTG_COMMANDER"
      ? shown
      : [...shown].sort((a, b) => (remaining(a) ?? Infinity) - (remaining(b) ?? Infinity));

  return (
    <div className="flex flex-col gap-3">
      <div className={cn("flex flex-wrap items-center gap-2 text-sm", format === "MTG_COMMANDER" && "hidden")}>
        <span className="text-muted-foreground">{t("watch.sortBy")}</span>
        {(
          [
            ["rating", t("watch.sortRating")],
            ["time", t("watch.sortTime")],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setSort(value)}
            aria-pressed={sort === value}
            className={cn(
              "rounded-full border px-3 py-1 transition-colors hover:bg-muted",
              sort === value && "border-primary bg-primary/10 text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <ul className="flex flex-col gap-3" aria-label={t("watch.title")}>
        {sorted.map((match) => {
          const left = remaining(match);
          if (match.format === "MTG_COMMANDER") return <CommanderRow key={match.id} match={match} />;
          return (
            <li key={match.id} className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4">
              <div className="flex w-20 flex-col items-center" title={t("watch.averageTitle")}>
                <span className="font-mono text-xl font-semibold tabular-nums" aria-label={t("watch.average", { rating: match.averageRating })}>
                  {match.averageRating}
                </span>
                <TierBadge tier={tierFor(match.averageRating, PLACEMENT_MATCHES)} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {match.players[0].username} <span className="font-mono text-primary">{match.games[0]} – {match.games[1]}</span>{" "}
                  {match.players[1].username}
                </p>
                <p className="text-xs text-muted-foreground">
                  {match.ranked ? t("watch.ranked") : t("watch.unranked")} ·{" "}
                  {t("watch.ratings", { a: match.players[0].rating, b: match.players[1].rating })} · {t(`watch.listStatus.${match.status as "READY_CHECK"}`)}
                </p>
              </div>
              <span
                className={cn(
                  "flex items-center gap-1 font-mono text-sm tabular-nums",
                  left !== null && left < 5 * 60_000 ? "text-destructive" : "text-muted-foreground",
                )}
                title={t("watch.timeTitle")}
                aria-label={left === null ? t("watch.notStarted") : t("watch.timeLeft", { time: formatCountdown(left) })}
              >
                <Clock className="size-3.5" />
                {left === null ? "—" : left === 0 ? t("match.resultEntry.timeUp") : formatCountdown(left)}
              </span>
              <span className="flex items-center gap-1 text-xs text-muted-foreground" title={t("watch.spectatorsTitle")}>
                <Users className="size-3.5" /> {match.spectators}/{MAX_SPECTATORS}
              </span>
              {match.full ? (
                <span className="text-xs text-muted-foreground">{t("watch.full")}</span>
              ) : (
                <Link href={`/watch/${match.id}`} className={cn(buttonVariants({ size: "sm" }))}>
                  <Eye /> {t("watch.watch")}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Partie de Commander en direct : joueurs et leurs points de vie, sans cote ni chrono. */
function CommanderRow({ match }: { match: LiveMatchSummary }) {
  const t = useT();
  return (
    <li className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4">
      <div className="flex w-20 flex-col items-center text-center">
        <Users className="size-5 text-primary" />
        <span className="text-xs text-muted-foreground">{t("commander.players", { count: match.players.length })}</span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap gap-x-4 gap-y-1 font-medium">
          {match.players.map((player, seat) => (
            <span key={player.username}>
              {player.username}{" "}
              <span className="font-mono text-primary tabular-nums" aria-label={t("commander.lifeOf", { name: player.username })}>
                {match.lives?.[seat] ?? "—"}
              </span>
            </span>
          ))}
        </p>
        <p className="text-xs text-muted-foreground">
          {formatLabel(t, "MTG_COMMANDER")} · {t(`watch.listStatus.${match.status as "READY_CHECK"}`)}
        </p>
      </div>
      <span className="flex items-center gap-1 text-xs text-muted-foreground" title={t("watch.spectatorsTitle")}>
        <Users className="size-3.5" /> {match.spectators}/{MAX_SPECTATORS}
      </span>
      {match.full ? (
        <span className="text-xs text-muted-foreground">{t("watch.full")}</span>
      ) : (
        <Link href={`/watch/${match.id}`} className={cn(buttonVariants({ size: "sm" }))}>
          <Eye /> {t("watch.watch")}
        </Link>
      )}
    </li>
  );
}
