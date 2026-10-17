"use client";

import type { PublicPlayer } from "@ygo/shared";
import { Loader2, Maximize, Volume2, VolumeX } from "lucide-react";
import { useRef, useState } from "react";
import { StreamVideo } from "@/app/[lang]/match/[id]/video-stage";
import { useT } from "@/i18n/client";

/**
 * Vidéo d'un joueur vue par un judge ou un spectateur, avec ses PV et ses manches (Yu-Gi-Oh!),
 * ou les compteurs passés en `children` (Commander).
 */
export function PlayerFeed({
  player,
  stream,
  lp = 0,
  games = 0,
  children,
}: {
  player: PublicPlayer;
  stream: MediaStream | null;
  lp?: number;
  games?: number;
  children?: React.ReactNode;
}) {
  const t = useT();
  const [muted, setMuted] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <div ref={containerRef} className="relative aspect-video overflow-hidden rounded-xl border bg-black">
        {stream ? (
          <StreamVideo stream={stream} muted={muted} onAutoplayBlocked={() => setMuted(true)} className="size-full object-contain" />
        ) : (
          <div className="flex size-full items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> {t("video.waitingCamera")}
          </div>
        )}
        <span className="absolute top-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-xs text-white">{player.username}</span>
        {stream && (
          <div className="absolute right-2 bottom-2 flex gap-1">
            <button
              type="button"
              className="rounded bg-black/60 p-1 text-white"
              aria-label={muted ? t("video.unmuteOf", { name: player.username }) : t("video.muteOf", { name: player.username })}
              onClick={() => setMuted((m) => !m)}
            >
              {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </button>
            <button
              type="button"
              className="rounded bg-black/60 p-1 text-white"
              aria-label={t("video.fullscreenOf", { name: player.username })}
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen();
                else void containerRef.current?.requestFullscreen();
              }}
            >
              <Maximize className="size-4" />
            </button>
          </div>
        )}
      </div>
      {children ?? (
      <div className="flex items-baseline justify-between rounded-lg border px-3 py-2">
        <span className="font-mono text-2xl font-bold tabular-nums" aria-label={t("lp.of", { name: player.username })}>
          {lp.toLocaleString(t.intl)}
        </span>
        <span className="text-sm text-muted-foreground">
          {t("lp.games")} <strong className="text-foreground">{games}</strong>
        </span>
      </div>
      )}
    </div>
  );
}
