"use client";

import { Camera, Loader2, Maximize, Mic, MicOff, Settings2, Volume2, VolumeX, WifiOff } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { type LocalMedia, useAudioLevel } from "@/lib/media";
import type { PeerStatus, RemoteMediaState } from "@/lib/peer";
import { cn } from "@/lib/utils";

export function StreamVideo({
  stream,
  muted,
  volume = 1,
  className,
  videoRef,
  onAutoplayBlocked,
}: {
  stream: MediaStream | null;
  muted: boolean;
  volume?: number;
  className?: string;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  /** Appelé si le navigateur refuse la lecture automatique avec le son (aucune interaction avec la page). */
  onAutoplayBlocked?: () => void;
}) {
  const localRef = useRef<HTMLVideoElement>(null);
  const ref = videoRef ?? localRef;

  // Lecture lancée explicitement : l'attribut autoPlay seul échoue silencieusement si Chrome bloque le son.
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (video.srcObject !== stream) video.srcObject = stream;
    video.muted = muted;
    if (!stream) return;
    const tryPlay = () => {
      video.play().catch((error: DOMException) => {
        if (error.name === "NotAllowedError") onAutoplayBlocked?.();
      });
    };
    tryPlay();
    video.addEventListener("loadedmetadata", tryPlay);
    return () => video.removeEventListener("loadedmetadata", tryPlay);
  }, [ref, stream, muted, onAutoplayBlocked]);

  useEffect(() => {
    if (ref.current) ref.current.volume = volume;
  }, [ref, volume]);

  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

export function RemoteVideo({
  stream,
  status,
  present,
  remoteMedia,
  opponentName,
  fullscreenOverlay,
}: {
  stream: MediaStream | null;
  status: PeerStatus;
  present: boolean;
  remoteMedia: RemoteMediaState;
  opponentName: string;
  /** Affiché par-dessus la vidéo en plein écran seulement (gestion des PV). */
  fullscreenOverlay?: React.ReactNode;
}) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const fullscreen = useIsFullscreen(containerRef);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [volume, setVolume] = useState(1);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const onAutoplayBlocked = useCallback(() => setSoundBlocked(true), []);
  const speaking = useAudioLevel(stream) > 0.08;

  const overlay = !present
    ? { icon: <WifiOff className="size-8" />, text: t("video.notConnected", { name: opponentName }) }
    : status === "connected" && stream
      ? null
      : status === "reconnecting"
        ? { icon: <Loader2 className="size-8 animate-spin" />, text: t("video.unstable") }
        : { icon: <Loader2 className="size-8 animate-spin" />, text: t("video.connecting") };

  return (
    <div
      ref={containerRef}
      className={cn(
        "group relative aspect-video w-full overflow-hidden rounded-xl border bg-black",
        speaking && !remoteMedia.micMuted && "ring-2 ring-primary/70",
      )}
    >
      <StreamVideo
        stream={stream}
        muted={soundBlocked}
        volume={volume}
        videoRef={videoRef}
        onAutoplayBlocked={onAutoplayBlocked}
        className="size-full object-contain"
      />

      {soundBlocked && !overlay && (
        <Button
          size="sm"
          className="absolute top-3 right-3"
          onClick={() => {
            setSoundBlocked(false);
            void videoRef.current?.play();
          }}
        >
          <Volume2 /> {t("video.enableSound")}
        </Button>
      )}

      {overlay && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 text-sm text-muted-foreground">
          {overlay.icon}
          {overlay.text}
        </div>
      )}

      <div className="absolute top-3 left-3 flex items-center gap-2 rounded-md bg-black/60 px-2 py-1 text-xs text-white">
        {opponentName}
        {remoteMedia.micMuted && <MicOff className="size-3.5 text-destructive" aria-label={t("video.micOff")} />}
      </div>

      <div
        className={cn(
          "absolute right-3 bottom-3 flex items-center gap-2 rounded-md bg-black/60 px-2 py-1 opacity-80 transition-opacity group-hover:opacity-100",
          fullscreen && fullscreenOverlay && "top-3 bottom-auto",
        )}
      >
        <button
          type="button"
          className="text-white"
          aria-label={volume === 0 ? t("video.unmute") : t("video.mute")}
          onClick={() => setVolume((v) => (v === 0 ? 1 : 0))}
        >
          {volume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          onChange={(e) => setVolume(Number(e.target.value))}
          aria-label={t("video.volume")}
          className="w-24 accent-primary"
        />
        <button
          type="button"
          className="text-white"
          aria-label={t("video.fullscreen")}
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen();
            else void containerRef.current?.requestFullscreen();
          }}
        >
          <Maximize className="size-4" />
        </button>
      </div>

      {fullscreen && fullscreenOverlay}
    </div>
  );
}

/** Vrai quand l'élément est affiché en plein écran. */
export function useIsFullscreen(ref: React.RefObject<HTMLElement | null>) {
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement !== null && document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [ref]);
  return fullscreen;
}

export function LocalPreview({ media }: { media: LocalMedia }) {
  const t = useT();
  const [showSettings, setShowSettings] = useState(false);
  const level = useAudioLevel(media.stream);

  return (
    <div className="flex flex-col gap-2">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border bg-black">
        {media.error ? (
          <div className="flex size-full flex-col items-center justify-center gap-2 p-4 text-center text-xs text-destructive">
            <Camera className="size-6" />
            {t(`video.errors.${media.error}`)}
          </div>
        ) : media.stream ? (
          <StreamVideo stream={media.stream} muted className="size-full object-contain" />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground">
            <Loader2 className="size-6 animate-spin" />
          </div>
        )}
        <span className="absolute top-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-xs text-white">{t("match.you")}</span>
      </div>

      <div className="flex items-center gap-2">
        <Button
          variant={media.micMuted ? "destructive" : "outline"}
          size="sm"
          onClick={media.toggleMic}
          disabled={!media.hasMic}
          title={t("video.shortcut")}
        >
          {media.micMuted ? <MicOff /> : <Mic />}
          {media.micMuted ? t("video.micOff") : t("video.mic")}
        </Button>
        {media.hasMic && !media.micMuted && (
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.min(100, level * 250)}%` }} />
          </div>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label={t("video.devices")}
          aria-expanded={showSettings}
          onClick={() => setShowSettings((v) => !v)}
        >
          <Settings2 />
        </Button>
      </div>
      {!media.hasMic && <p className="text-xs text-muted-foreground">{t("video.noMic")}</p>}

      {showSettings && (
        <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
          <DeviceSelect
            label={t("video.camera")}
            devices={media.devices.video}
            value={media.selected.videoId ?? currentDeviceId(media.stream, "video")}
            onChange={(id) => media.selectDevice("video", id)}
          />
          <DeviceSelect
            label={t("video.mic")}
            devices={media.devices.audio}
            value={media.selected.audioId ?? currentDeviceId(media.stream, "audio")}
            onChange={(id) => media.selectDevice("audio", id)}
          />
        </div>
      )}
    </div>
  );
}

function currentDeviceId(stream: MediaStream | null, kind: "video" | "audio") {
  const track = kind === "video" ? stream?.getVideoTracks()[0] : stream?.getAudioTracks()[0];
  return track?.getSettings().deviceId;
}

function DeviceSelect({
  label,
  devices,
  value,
  onChange,
}: {
  label: string;
  devices: MediaDeviceInfo[];
  value: string | undefined;
  onChange: (deviceId: string) => void;
}) {
  const t = useT();
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <select
        className="h-8 rounded-md border bg-background px-2 text-sm"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        disabled={devices.length === 0}
      >
        {devices.length === 0 && <option value="">{t("video.noDevice")}</option>}
        {devices.map((device, i) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.label || `${label} ${i + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
}
