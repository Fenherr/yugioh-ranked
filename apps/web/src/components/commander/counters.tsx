"use client";

import { type CommanderCommand, type CommanderLive, commanderRules, isEliminated, type PublicPlayer } from "@ygo/shared";
import { EyeOff, Flag, Heart, Minus, Plus, Shield, Skull, Undo2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils";

export type SendCommander = (command: CommanderCommand) => Promise<boolean>;

/** Couleur des points de vie : orange sous le quart des PV de départ, rouge à 0. */
function lifeTone(live: CommanderLive, life: number) {
  const start = commanderRules(live.seats.length).startingLife;
  return life <= 0 ? "text-destructive" : life <= start / 4 ? "text-orange-400" : "text-foreground";
}

/** Résumé en lecture seule des compteurs d'un joueur (salle, spectateurs, judges). */
export function SeatSummary({
  live,
  seat,
  players,
  compact = false,
  className,
}: {
  live: CommanderLive;
  seat: number;
  players: PublicPlayer[];
  compact?: boolean;
  className?: string;
}) {
  const t = useT();
  const s = live.seats[seat];
  const rules = commanderRules(live.seats.length);
  const out = isEliminated(live, seat);
  const name = players[seat]?.username ?? "?";
  return (
    <div className={cn("flex flex-col gap-1.5", out && "opacity-60", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <span
          className={cn("font-mono font-bold tabular-nums", compact ? "text-2xl" : "text-4xl", lifeTone(live, s.life))}
          aria-label={t("commander.lifeOf", { name })}
        >
          {s.life}
        </span>
        {out && (
          <span className="flex items-center gap-1 rounded bg-destructive/15 px-1.5 py-0.5 text-xs text-destructive">
            <Skull className="size-3" /> {s.conceded ? t("commander.conceded") : t("commander.eliminated")}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className={cn(s.poison > 0 && "text-foreground")} aria-label={t("commander.poisonOf", { name })}>
          ☠ {s.poison}/{rules.poisonLimit}
        </span>
        {s.commanderDamage.map((damage, from) =>
          from === seat || (damage === 0 && compact) ? null : (
            <span
              key={from}
              className={cn(damage >= rules.commanderDamageLimit - 5 && damage > 0 && "text-orange-400")}
              title={t("commander.commanderDamageFrom", { name: players[from]?.username ?? "?" })}
            >
              <Shield className="mr-0.5 inline size-3" />
              {players[from]?.username ?? "?"} {damage}/{rules.commanderDamageLimit}
            </span>
          ),
        )}
      </div>
    </div>
  );
}

const LIFE_STEPS = [-10, -5, -1, 1, 5];

/** Ses propres compteurs, modifiables : PV, poison, blessures reçues de chaque commandant adverse. */
export function MyCounters({
  live,
  seat,
  players,
  send,
  disabled,
}: {
  live: CommanderLive;
  seat: number;
  players: PublicPlayer[];
  send: SendCommander;
  disabled: boolean;
}) {
  const t = useT();
  const [amount, setAmount] = useState("");
  const me = live.seats[seat];
  const locked = disabled || me.conceded;
  const parsed = Number.parseInt(amount, 10);
  const valid = Number.isInteger(parsed) && parsed > 0;
  const canUndo = !locked && live.history.some((e) => e.seat === seat);

  async function apply(sign: -1 | 1) {
    if (valid && (await send({ type: "LIFE", amount: sign * parsed }))) setAmount("");
  }

  return (
    <section aria-label={t("commander.myCounters")} className="flex flex-col gap-4 rounded-xl border border-primary/30 bg-card p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{t("commander.myCounters")}</p>
        <Button variant="ghost" size="sm" disabled={!canUndo} onClick={() => send({ type: "UNDO" })}>
          <Undo2 /> {t("lp.undo")}
        </Button>
      </div>
      <SeatSummary live={live} seat={seat} players={players} />

      <div className="flex flex-col gap-2">
        <span className="flex items-center gap-1 text-xs font-medium">
          <Heart className="size-3.5" /> {t("commander.life")}
        </span>
        <div className="flex flex-wrap gap-1.5">
          {LIFE_STEPS.map((step) => (
            <Button key={step} variant="outline" size="sm" disabled={locked} onClick={() => send({ type: "LIFE", amount: step })}>
              {step > 0 ? `+${step}` : `−${-step}`}
            </Button>
          ))}
        </div>
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void apply(-1); // Entrée = perte de PV, le cas le plus fréquent
          }}
        >
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder={t("lp.amount")}
            aria-label={t("commander.lifeAmount")}
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 4))}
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
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium">☠ {t("commander.poison")}</span>
        <Button variant="outline" size="icon-sm" disabled={locked || me.poison === 0} onClick={() => send({ type: "POISON", amount: -1 })} aria-label={t("commander.poisonMinus")}>
          <Minus />
        </Button>
        <span className="w-6 text-center font-mono tabular-nums">{me.poison}</span>
        <Button variant="outline" size="icon-sm" disabled={locked} onClick={() => send({ type: "POISON", amount: 1 })} aria-label={t("commander.poisonPlus")}>
          <Plus />
        </Button>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1 text-xs font-medium">
          <Shield className="size-3.5" /> {t("commander.commanderDamageTitle")}
        </span>
        {players.map((player, from) =>
          from === seat ? null : (
            <div key={player.id} className="flex flex-wrap items-center gap-1.5 text-sm">
              <span className="min-w-24 flex-1 truncate">{player.username}</span>
              <Button
                variant="outline"
                size="icon-sm"
                disabled={locked || me.commanderDamage[from] === 0}
                onClick={() => send({ type: "COMMANDER", from, amount: -1 })}
                aria-label={t("commander.commanderMinus", { name: player.username })}
              >
                <Minus />
              </Button>
              <span className="w-8 text-center font-mono tabular-nums">{me.commanderDamage[from]}</span>
              {[1, 5].map((step) => (
                <Button
                  key={step}
                  variant="outline"
                  size="sm"
                  disabled={locked}
                  onClick={() => send({ type: "COMMANDER", from, amount: step })}
                  aria-label={t("commander.commanderPlus", { name: player.username, amount: step })}
                >
                  +{step}
                </Button>
              ))}
            </div>
          ),
        )}
        <p className="text-xs text-muted-foreground">{t("commander.commanderDamageHint")}</p>
      </div>

      <Button
        variant="ghost"
        size="sm"
        className="self-start text-destructive"
        disabled={locked}
        onClick={() => {
          if (window.confirm(t("commander.concedeConfirm"))) void send({ type: "CONCEDE" });
        }}
      >
        <Flag /> {t("commander.concede")}
      </Button>
    </section>
  );
}

/**
 * Barre des compteurs en plein écran (vidéo d'un adversaire) : PV de tous les joueurs, saisie rapide de ses PV
 * et des blessures infligées par le commandant de l'adversaire affiché.
 */
export function CommanderFullscreenBar({
  live,
  seat,
  opponentSeat,
  players,
  send,
  disabled,
}: {
  live: CommanderLive;
  seat: number;
  opponentSeat: number;
  players: PublicPlayer[];
  send: SendCommander;
  disabled: boolean;
}) {
  const t = useT();
  const [hidden, setHidden] = useState(false);
  const locked = disabled || live.seats[seat].conceded;
  const opponent = players[opponentSeat]?.username ?? "?";

  if (hidden) {
    return (
      <Button size="sm" variant="secondary" className="absolute bottom-3 left-3" onClick={() => setHidden(false)}>
        <Heart /> {t("lp.showBar")}
      </Button>
    );
  }

  return (
    <div
      role="region"
      aria-label={t("lp.fullscreenBar")}
      className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-x-6 gap-y-2 bg-black/75 px-4 py-3 text-white backdrop-blur-sm"
    >
      {players.map((player, i) => (
        <div key={player.id} className={cn("flex flex-col leading-tight", isEliminated(live, i) && "opacity-50")}>
          <span className="text-xs text-white/70">{i === seat ? t("match.you") : player.username}</span>
          <span className={cn("font-mono text-2xl font-bold tabular-nums", live.seats[i].life <= 0 && "text-destructive")}>
            {live.seats[i].life}
          </span>
        </div>
      ))}
      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        {LIFE_STEPS.map((step) => (
          <Button key={step} variant="secondary" size="sm" disabled={locked} onClick={() => send({ type: "LIFE", amount: step })}>
            {step > 0 ? `+${step}` : `−${-step}`}
          </Button>
        ))}
        <Button variant="secondary" size="sm" disabled={locked} onClick={() => send({ type: "POISON", amount: 1 })}>
          ☠ +1
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={locked}
          onClick={() => send({ type: "COMMANDER", from: opponentSeat, amount: 1 })}
          title={t("commander.commanderPlus", { name: opponent, amount: 1 })}
        >
          <Shield /> {opponent} +1
        </Button>
        <Button variant="secondary" size="sm" disabled={locked} onClick={() => send({ type: "UNDO" })} aria-label={t("lp.undo")}>
          <Undo2 />
        </Button>
        <Button variant="ghost" size="icon-sm" className="text-white" aria-label={t("lp.hideBar")} onClick={() => setHidden(true)}>
          <EyeOff />
        </Button>
      </div>
    </div>
  );
}
