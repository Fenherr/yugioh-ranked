"use client";

import { type LiveMatchSummary, MAX_SPECTATORS, PLACEMENT_MATCHES, tierFor } from "@ygo/shared";
import { ChevronLeft, ChevronRight, Clock, Eye, Radio, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TierBadge } from "@/components/tier-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { useSession } from "@/lib/auth-client";
import { useGame } from "@/lib/game";
import { formatCountdown, useServerClock, useSocket } from "@/lib/realtime";
import { cn } from "@/lib/utils";

const REFRESH_MS = 10_000;

/** « Créer un compte » : seulement pour les visiteurs non connectés. */
export function RegisterButton() {
  const t = useT();
  const { data: session, isPending } = useSession();
  if (isPending || session) return null;
  return (
    <Link href="/register" className={buttonVariants({ size: "lg", variant: "outline" })}>
      {t("home.register")}
    </Link>
  );
}

/** Carrousel des matchs en cours (membres connectés) ; rien n'est affiché s'il n'y en a aucun. */
export function LiveCarousel() {
  const { data: session } = useSession();
  if (!session?.user.username) return null;
  return <Carousel />;
}

function Carousel() {
  const t = useT();
  const { socket, connected } = useSocket();
  const [matches, setMatches] = useState<LiveMatchSummary[]>([]);
  const trackRef = useRef<HTMLUListElement>(null);
  const now = useServerClock(0);
  const game = useGame();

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

  // Seulement les matchs du jeu choisi dans l'en-tête.
  const shown = matches.filter((m) => m.game === game);
  if (shown.length === 0) return null;

  // Défilement d'une carte (largeur visible approximative) vers la gauche ou la droite.
  const scroll = (direction: -1 | 1) => {
    const track = trackRef.current;
    if (track) track.scrollBy({ left: direction * track.clientWidth * 0.8, behavior: "smooth" });
  };

  return (
    <section aria-labelledby="live-carousel-title" className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <h2 id="live-carousel-title" className="flex items-center gap-2 text-xl font-semibold">
          <Radio className="size-5 text-primary" /> {t("home.live.title")}
        </h2>
        <Link href="/watch" className="text-sm text-primary hover:underline">
          {t("home.live.all")}
        </Link>
        {shown.length > 1 && (
          <div className="ml-auto flex gap-1">
            <Button variant="outline" size="icon-sm" onClick={() => scroll(-1)} aria-label={t("home.live.previous")}>
              <ChevronLeft />
            </Button>
            <Button variant="outline" size="icon-sm" onClick={() => scroll(1)} aria-label={t("home.live.next")}>
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>

      <ul
        ref={trackRef}
        aria-label={t("home.live.title")}
        className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [scrollbar-width:thin]"
      >
        {shown.map((match) => {
          const left = match.endsAt ? Math.max(0, new Date(match.endsAt).getTime() - now) : null;
          return (
            <li
              key={match.id}
              className="flex w-72 shrink-0 snap-start flex-col gap-3 rounded-xl border bg-card p-4 sm:w-80"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-destructive">
                  <span className="size-2 animate-pulse rounded-full bg-destructive" aria-hidden />
                  {t("home.live.badge")}
                </span>
                <span className="text-xs text-muted-foreground">{match.ranked ? t("watch.ranked") : t("watch.unranked")}</span>
              </div>

              {match.format === "MTG_COMMANDER" ? (
                <ul className="grid grid-cols-2 gap-2 text-sm">
                  {match.players.map((player, seat) => (
                    <li key={player.username} className="flex items-baseline justify-between gap-2 rounded-md border px-2 py-1">
                      <span className="truncate">{player.username}</span>
                      <span className="font-mono font-semibold text-primary tabular-nums">{match.lives?.[seat]}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center">
                  <PlayerName name={match.players[0].username} rating={match.players[0].rating} />
                  <span className="font-mono text-2xl font-bold text-primary tabular-nums">
                    {match.games[0]}–{match.games[1]}
                  </span>
                  <PlayerName name={match.players[1].username} rating={match.players[1].rating} />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className={cn("flex items-center gap-1.5", match.format === "MTG_COMMANDER" && "hidden")} title={t("watch.averageTitle")}>
                  <TierBadge tier={tierFor(match.averageRating, PLACEMENT_MATCHES)} />
                  <span aria-label={t("watch.average", { rating: match.averageRating })} className="tabular-nums">
                    {match.averageRating}
                  </span>
                </span>
                <span
                  className={cn("flex items-center gap-1 font-mono tabular-nums", left !== null && left < 5 * 60_000 && "text-destructive")}
                  title={t("watch.timeTitle")}
                >
                  <Clock className="size-3.5" />
                  {left === null ? t(`watch.listStatus.${match.status as "READY_CHECK"}`) : formatCountdown(left)}
                </span>
                <span className="ml-auto flex items-center gap-1" title={t("watch.spectatorsTitle")}>
                  <Users className="size-3.5" /> {match.spectators}/{MAX_SPECTATORS}
                </span>
              </div>

              {match.full ? (
                <span className="text-center text-xs text-muted-foreground">{t("watch.full")}</span>
              ) : (
                <Link href={`/watch/${match.id}`} className={buttonVariants({ size: "sm" })}>
                  <Eye /> {t("watch.watch")}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PlayerName({ name, rating }: { name: string; rating: number }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-semibold">{name}</p>
      <p className="text-xs text-muted-foreground tabular-nums">{rating}</p>
    </div>
  );
}
