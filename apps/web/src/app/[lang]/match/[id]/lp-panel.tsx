"use client";

import { type DuelFormatId, FORMATS, type LiveCommand, type LiveState, liveWinner, type Slot, startingLpOf } from "@ygo/shared";
import { Clock, Divide, EyeOff, Heart, Minus, Plus, RotateCcw, Skull, Undo2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils";

type Send = (command: LiveCommand) => Promise<boolean>;

/** Raccourcis de PV du format (100 / 500 / 1000 et ½ en Yu-Gi-Oh! ; 1 / 2 / 3 / 5 en Magic). */
const shortcutsOf = (format: DuelFormatId) => ({ quick: FORMATS[format].quickDamage, halve: FORMATS[format].halve });

export function ScoreBar({ live, mySlot, myName, opponentName }: { live: LiveState; mySlot: Slot; myName: string; opponentName: string }) {
  const t = useT();
  const opp: Slot = mySlot === 0 ? 1 : 0;
  return (
    <div className="flex items-center justify-center gap-4 rounded-lg border bg-card px-4 py-2 text-sm">
      <span className="truncate text-muted-foreground">{myName}</span>
      <span className="font-mono text-xl font-semibold tabular-nums">
        {live.games[mySlot]} – {live.games[opp]}
      </span>
      <span className="truncate text-muted-foreground">{opponentName}</span>
      <span className="ml-2 rounded bg-muted px-2 py-0.5 text-xs">
        {liveWinner(live) === null ? t("lp.game", { game: live.game }) : t("lp.bo3Done")}
      </span>
    </div>
  );
}

function LpValue({ value, start, large }: { value: number; start: number; large?: boolean }) {
  const t = useT();
  const ratio = Math.min(1, value / start);
  return (
    <div className="flex flex-col gap-1.5">
      <span
        className={cn(
          "font-mono font-bold tabular-nums",
          large ? "text-5xl" : "text-4xl",
          value === 0 ? "text-destructive" : ratio <= 0.25 ? "text-orange-400" : "text-foreground",
        )}
      >
        {value.toLocaleString(t.intl)}
      </span>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full transition-[width] duration-500", ratio <= 0.25 ? "bg-orange-400" : "bg-primary")}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
    </div>
  );
}

function History({ live, slot }: { live: LiveState; slot: Slot }) {
  const t = useT();
  const entries = live.history.filter((e) => e.slot === slot && e.game === live.game).slice(-5).reverse();
  if (entries.length === 0) return <p className="text-xs text-muted-foreground">{t("lp.noChange")}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5 text-xs">
      {entries.map((e) => {
        const delta = e.after - e.before;
        return (
          <li
            key={e.id}
            className={cn("rounded px-1.5 py-0.5 font-mono tabular-nums", delta < 0 ? "bg-destructive/15 text-destructive" : "bg-primary/15 text-primary")}
          >
            {delta > 0 ? "+" : ""}
            {delta.toLocaleString(t.intl)}
          </li>
        );
      })}
    </ul>
  );
}

export function OpponentLp({ live, slot, name }: { live: LiveState; slot: Slot; name: string }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <p className="text-sm text-muted-foreground">{t("lp.of", { name })}</p>
      <LpValue value={live.lp[slot]} start={startingLpOf(live)} />
      <History live={live} slot={slot} />
    </div>
  );
}

/** Saisie de ses propres PV : état partagé par le panneau normal et la barre du plein écran. */
function useMyLp(live: LiveState, slot: Slot, send: Send, disabled: boolean) {
  const t = useT();
  const [amount, setAmount] = useState("");
  const lp = live.lp[slot];
  const decided = liveWinner(live) !== null;
  const locked = disabled || decided;
  const parsed = Number.parseInt(amount, 10);
  const valid = Number.isInteger(parsed) && parsed > 0;
  const canUndoLp = !locked && live.history.some((e) => e.slot === slot && e.game === live.game);

  async function apply(sign: -1 | 1) {
    if (!valid) return;
    if (await send({ type: "LP", op: { kind: "delta", amount: sign * parsed } })) setAmount("");
  }
  const gameLost = () => {
    if (window.confirm(t("lp.gameLostConfirm"))) void send({ type: "GAME_LOST" });
  };
  return { lp, decided, locked, amount, setAmount, valid, canUndoLp, apply, gameLost };
}

export function MyLp({
  live,
  slot,
  send,
  disabled,
  format,
}: {
  live: LiveState;
  slot: Slot;
  send: Send;
  disabled: boolean;
  format: DuelFormatId;
}) {
  const { quick, halve } = shortcutsOf(format);
  const t = useT();
  const { lp, decided, locked, amount, setAmount, valid, canUndoLp, apply, gameLost } = useMyLp(live, slot, send, disabled);
  const lastGame = live.gameLog.at(-1);
  const canUndoGame =
    !disabled && lastGame?.loser === slot && !live.history.some((e) => e.game > lastGame.game);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-card p-4">
      <p className="text-sm text-muted-foreground">{t("lp.yours")}</p>
      <LpValue value={lp} start={startingLpOf(live)} large />

      <div className="flex flex-wrap gap-1.5">
        {quick.map((damage) => (
          <Button
            key={damage}
            variant="outline"
            size="sm"
            disabled={locked}
            onClick={() => send({ type: "LP", op: { kind: "delta", amount: -damage } })}
          >
            −{damage.toLocaleString(t.intl)}
          </Button>
        ))}
        {halve && (
          <Button variant="outline" size="sm" disabled={locked} onClick={() => send({ type: "LP", op: { kind: "halve" } })}>
            <Divide /> ½
          </Button>
        )}
      </div>

      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void apply(-1); // Entrée = dégâts, le cas le plus fréquent
        }}
      >
        <input
          inputMode="numeric"
          pattern="[0-9]*"
          placeholder={t("lp.amount")}
          aria-label={t("lp.amountLabel")}
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 6))}
          disabled={locked}
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 font-mono text-sm"
        />
        <Button type="submit" size="sm" variant="destructive" disabled={locked || !valid} aria-label={t("lp.remove")}>
          <Minus />
        </Button>
        <Button type="button" size="sm" variant="secondary" disabled={locked || !valid} onClick={() => apply(1)} aria-label={t("lp.add")}>
          <Plus />
        </Button>
      </form>

      <History live={live} slot={slot} />

      <div className="flex flex-wrap gap-1.5">
        <Button variant="ghost" size="sm" disabled={!canUndoLp} onClick={() => send({ type: "LP_UNDO" })}>
          <Undo2 /> {t("lp.undo")}
        </Button>
        <Button
          key="game-lost"
          variant={lp === 0 ? "destructive" : "ghost"}
          size="sm"
          className="ml-auto"
          disabled={locked}
          onClick={gameLost}
        >
          <Skull /> {t("lp.gameLost")}
        </Button>
      </div>
      {canUndoGame && (
        <Button
          key="game-undo"
          variant="link"
          size="sm"
          className="h-auto self-start p-0 text-muted-foreground"
          onClick={() => send({ type: "GAME_UNDO" })}
        >
          <RotateCcw /> {t("lp.undoGame", { game: lastGame!.game })}
        </Button>
      )}
      {lp === 0 && !decided && (
        <p className="text-xs text-destructive">{t("lp.zero")}</p>
      )}
    </div>
  );
}

/**
 * Barre des PV en plein écran (vidéo de l'adversaire) : PV des deux joueurs, manches, chrono, et saisie
 * de ses propres PV sans quitter le plein écran. Repliable pour dégager la vidéo.
 */
export function FullscreenLp({
  live,
  mySlot,
  send,
  disabled,
  myName,
  opponentName,
  clock,
  format,
}: {
  format: DuelFormatId;
  live: LiveState;
  mySlot: Slot;
  send: Send;
  disabled: boolean;
  myName: string;
  opponentName: string;
  clock: string | null;
}) {
  const t = useT();
  const [hidden, setHidden] = useState(false);
  const { lp, locked, amount, setAmount, valid, canUndoLp, apply, gameLost } = useMyLp(live, mySlot, send, disabled);
  const { quick, halve } = shortcutsOf(format);
  const opp: Slot = mySlot === 0 ? 1 : 0;

  if (hidden) {
    return (
      <Button size="sm" variant="secondary" className="absolute bottom-3 left-3" onClick={() => setHidden(false)}>
        <Heart /> {t("lp.showBar")}
      </Button>
    );
  }

  const value = (n: number) => (
    <span className={cn("font-mono text-3xl font-bold tabular-nums", n === 0 ? "text-destructive" : n <= startingLpOf(live) / 4 && "text-orange-400")}>
      {n.toLocaleString(t.intl)}
    </span>
  );

  return (
    <div
      role="region"
      aria-label={t("lp.fullscreenBar")}
      className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-x-6 gap-y-2 bg-black/75 px-4 py-3 text-white backdrop-blur-sm"
    >
      <div className="flex flex-col leading-tight">
        <span className="text-xs text-white/70">{opponentName}</span>
        <span aria-label={t("lp.of", { name: opponentName })}>{value(live.lp[opp])}</span>
      </div>
      <div className="flex flex-col items-center leading-tight">
        <span className="font-mono text-lg font-semibold tabular-nums">
          {live.games[mySlot]} – {live.games[opp]}
        </span>
        {clock && (
          <span className="flex items-center gap-1 font-mono text-sm tabular-nums text-white/80">
            <Clock className="size-3.5" /> {clock}
          </span>
        )}
      </div>
      <div className="flex flex-col leading-tight">
        <span className="text-xs text-white/70">{myName}</span>
        <span aria-label={t("lp.yours")}>{value(lp)}</span>
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        {quick.map((damage) => (
          <Button
            key={damage}
            variant="secondary"
            size="sm"
            disabled={locked}
            onClick={() => send({ type: "LP", op: { kind: "delta", amount: -damage } })}
          >
            −{damage.toLocaleString(t.intl)}
          </Button>
        ))}
        {halve && (
          <Button variant="secondary" size="sm" disabled={locked} onClick={() => send({ type: "LP", op: { kind: "halve" } })}>
            <Divide /> ½
          </Button>
        )}
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void apply(-1);
          }}
        >
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder={t("lp.amount")}
            aria-label={t("lp.amountLabel")}
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 6))}
            disabled={locked}
            className="h-8 w-24 rounded-md border border-white/20 bg-black/40 px-2 font-mono text-sm"
          />
          <Button type="submit" size="sm" variant="destructive" disabled={locked || !valid} aria-label={t("lp.remove")}>
            <Minus />
          </Button>
          <Button type="button" size="sm" variant="secondary" disabled={locked || !valid} onClick={() => apply(1)} aria-label={t("lp.add")}>
            <Plus />
          </Button>
        </form>
        <Button variant="secondary" size="sm" disabled={!canUndoLp} onClick={() => send({ type: "LP_UNDO" })} aria-label={t("lp.undo")}>
          <Undo2 />
        </Button>
        <Button variant={lp === 0 ? "destructive" : "secondary"} size="sm" disabled={locked} onClick={gameLost}>
          <Skull /> {t("lp.gameLost")}
        </Button>
        <Button variant="ghost" size="icon-sm" className="text-white" aria-label={t("lp.hideBar")} onClick={() => setHidden(true)}>
          <EyeOff />
        </Button>
      </div>
    </div>
  );
}
