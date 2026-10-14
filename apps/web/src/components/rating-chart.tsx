"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type ChartPoint = {
  date: string | null;
  rating: number;
  delta: number;
  opponent: string | null;
  result: "WIN" | "LOSS" | "DOUBLE_LOSS" | "CANCELLED" | "DISPUTED" | null;
};

const HEIGHT = 220;
const PAD = { top: 16, right: 56, bottom: 28, left: 44 };

const RESULT_LABEL = { WIN: "Victoire", LOSS: "Défaite", DOUBLE_LOSS: "Défaite des deux", CANCELLED: "Annulé", DISPUTED: "Litige" };

/** Graduations « rondes » couvrant [min, max] (pas de 25, 50, 100, 200…). */
function niceTicks(min: number, max: number, count = 4) {
  const raw = (max - min) / count;
  const step = [25, 50, 100, 200, 250, 500].find((s) => s >= raw) ?? 1000;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end; v += step) ticks.push(v);
  return ticks;
}

/**
 * Évolution de la cote, un point par match classé. Une seule série : pas de légende,
 * le titre de la carte la nomme. Viseur + infobulle au survol et aux flèches du clavier.
 */
export function RatingChart({ points }: { points: ChartPoint[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const geometry = useMemo(() => {
    const ratings = points.map((p) => p.rating);
    const ticks = niceTicks(Math.min(...ratings) - 10, Math.max(...ratings) + 10);
    const yMin = ticks[0];
    const yMax = ticks.at(-1)!;
    const plotW = width - PAD.left - PAD.right;
    const plotH = HEIGHT - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
    const y = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin || 1)) * plotH;
    const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.rating).toFixed(1)}`).join(" ");
    return { ticks, x, y, path, plotW };
  }, [points, width]);

  if (points.length < 2) {
    return <p className="py-10 text-center text-sm text-muted-foreground">Aucun match classé pour l&apos;instant.</p>;
  }

  const { ticks, x, y, path, plotW } = geometry;
  const last = points.length - 1;
  const hovered = active !== null ? points[active] : null;

  function indexAt(clientX: number, target: SVGSVGElement) {
    const rect = target.getBoundingClientRect();
    const ratio = (clientX - rect.left - PAD.left) / plotW;
    return Math.min(last, Math.max(0, Math.round(ratio * last)));
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <svg
        width={width}
        height={HEIGHT}
        role="img"
        tabIndex={0}
        aria-label={`Évolution de la cote sur ${last} matchs : de ${points[0].rating} à ${points[last].rating}. Flèches gauche/droite pour parcourir.`}
        className="block touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onPointerMove={(e) => setActive(indexAt(e.clientX, e.currentTarget))}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setActive((i) => Math.max(0, (i ?? last) - 1));
          else if (e.key === "ArrowRight") setActive((i) => Math.min(last, (i ?? -1) + 1));
          else if (e.key === "Escape") setActive(null);
          else return;
          e.preventDefault();
        }}
      >
        {/* Grille horizontale discrète (1px, pleine) et graduations */}
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className="stroke-border" strokeWidth={1} />
            <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
              {tick}
            </text>
          </g>
        ))}
        <text x={PAD.left} y={HEIGHT - 8} className="fill-muted-foreground text-[11px]">
          Début
        </text>
        <text x={width - PAD.right} y={HEIGHT - 8} textAnchor="end" className="fill-muted-foreground text-[11px]">
          Dernier match
        </text>

        <path d={path} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

        {/* Valeur actuelle en bout de courbe (texte neutre, la pastille porte la couleur) */}
        <circle cx={x(last)} cy={y(points[last].rating)} r={4} className="fill-primary stroke-card" strokeWidth={2} />
        <text x={x(last) + 10} y={y(points[last].rating)} dy="0.32em" className="fill-foreground text-xs font-semibold tabular-nums">
          {points[last].rating}
        </text>

        {active !== null && (
          <g pointerEvents="none">
            <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="stroke-muted-foreground/60" strokeWidth={1} />
            <circle cx={x(active)} cy={y(points[active].rating)} r={5} className="fill-primary stroke-card" strokeWidth={2} />
          </g>
        )}
      </svg>

      {hovered && active !== null && (
        <div
          role="status"
          className="pointer-events-none absolute top-2 z-10 min-w-36 rounded-md border bg-popover px-3 py-2 text-xs shadow-md"
          style={x(active) > width / 2 ? { right: width - x(active) + 12 } : { left: x(active) + 12 }}
        >
          <p className="text-base font-semibold tabular-nums">
            {hovered.rating}
            {active > 0 && (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {hovered.delta >= 0 ? "+" : ""}
                {hovered.delta}
              </span>
            )}
          </p>
          {active === 0 ? (
            <p className="text-muted-foreground">Cote de départ</p>
          ) : (
            <>
              <p className="text-muted-foreground">
                {RESULT_LABEL[hovered.result!]} contre {hovered.opponent}
              </p>
              <p className="text-muted-foreground">
                {new Date(hovered.date!).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
