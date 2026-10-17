"use client";

import { Check, ZoomIn } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

/** Côté du cadre de recadrage à l'écran (px CSS). */
const VIEW = 256;
const MAX_ZOOM = 4;

export type Crop = { x: number; y: number; size: number };

/**
 * Choix de la partie de la photo à afficher : on fait glisser l'image dans le cadre et on règle le zoom.
 * Le recadrage est fait sur le serveur (un GIF animé reste animé) : on n'envoie que la zone choisie,
 * en pixels de l'image d'origine.
 */
export function AvatarCropper({
  file,
  pending,
  onCancel,
  onSave,
  onInvalid,
}: {
  file: File;
  pending: boolean;
  onCancel: () => void;
  onSave: (crop: Crop) => void;
  onInvalid: () => void;
}) {
  const t = useT();
  // Lecture en « data URL » (pas d'URL blob à révoquer, ce qui posait problème avec les effets rejoués en dev).
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const reader = new FileReader();
    reader.onload = () => setUrl(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => onInvalid();
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file, onInvalid]);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{
    pointerX: number;
    pointerY: number;
    x: number;
    y: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  // Échelle « couvrir » : le petit côté de l'image remplit le cadre au zoom 1.
  const scale = natural ? (VIEW / Math.min(natural.w, natural.h)) * zoom : 1;
  const shown = natural ? { w: natural.w * scale, h: natural.h * scale } : { w: VIEW, h: VIEW };
  // L'image couvre toujours tout le cadre.
  const clamp = (x: number, y: number, w = shown.w, h = shown.h) => ({
    x: Math.min(0, Math.max(VIEW - w, x)),
    y: Math.min(0, Math.max(VIEW - h, y)),
  });

  function changeZoom(next: number) {
    if (!natural) return;
    // Zoom autour du centre du cadre.
    const nextScale = (VIEW / Math.min(natural.w, natural.h)) * next;
    const cx = (VIEW / 2 - offset.x) / scale;
    const cy = (VIEW / 2 - offset.y) / scale;
    const w = natural.w * nextScale;
    const h = natural.h * nextScale;
    setZoom(next);
    setOffset(clamp(VIEW / 2 - cx * nextScale, VIEW / 2 - cy * nextScale, w, h));
  }

  const crop: Crop = {
    x: -offset.x / scale,
    y: -offset.y / scale,
    size: VIEW / scale,
  };

  return (
    <div className="flex basis-full flex-col gap-3 rounded-xl border p-4" role="group" aria-label={t("settings.avatar.cropTitle")}>
      <p className="text-sm font-medium">{t("settings.avatar.cropTitle")}</p>
      <div
        className="relative touch-none overflow-hidden rounded-lg bg-muted select-none"
        style={{
          width: VIEW,
          height: VIEW,
          cursor: dragging ? "grabbing" : "grab",
        }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            pointerX: event.clientX,
            pointerY: event.clientY,
            x: offset.x,
            y: offset.y,
          };
          setDragging(true);
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start) return;
          setOffset(clamp(start.x + event.clientX - start.pointerX, start.y + event.clientY - start.pointerY));
        }}
        onPointerUp={() => {
          drag.current = null;
          setDragging(false);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
        }}
        onWheel={(event) => changeZoom(Math.min(MAX_ZOOM, Math.max(1, zoom - event.deltaY / 500)))}
      >
        {url && (
          // eslint-disable-next-line @next/next/no-img-element -- aperçu local (data:), GIF animé compris
          <img
            src={url}
            alt=""
            draggable={false}
            onLoad={(event) => {
              const img = event.currentTarget;
              const size = { w: img.naturalWidth, h: img.naturalHeight };
              setNatural(size);
              const s = VIEW / Math.min(size.w, size.h);
              setOffset({
                x: (VIEW - size.w * s) / 2,
                y: (VIEW - size.h * s) / 2,
              });
            }}
            onError={onInvalid}
            className="pointer-events-none absolute max-w-none"
            style={{
              left: offset.x,
              top: offset.y,
              width: shown.w,
              height: shown.h,
              visibility: natural ? "visible" : "hidden",
            }}
          />
        )}
        {/* Aperçu de l'avatar rond : l'extérieur du cercle est assombri. */}
        <div className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
      </div>
      <label className="flex items-center gap-2 text-sm" style={{ width: VIEW }}>
        <ZoomIn className="size-4 shrink-0" aria-hidden />
        <span className="sr-only">{t("settings.avatar.zoom")}</span>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={zoom}
          disabled={!natural}
          onChange={(event) => changeZoom(Number(event.target.value))}
          aria-label={t("settings.avatar.zoom")}
          className="flex-1 accent-primary"
        />
      </label>
      <p className="text-xs text-muted-foreground">{t("settings.avatar.cropHint")}</p>
      <div className="flex gap-2">
        <Button disabled={!natural || pending} onClick={() => onSave(crop)}>
          <Check /> {t("settings.avatar.save")}
        </Button>
        <Button variant="ghost" disabled={pending} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}
