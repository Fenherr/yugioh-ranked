"use client";

import type { CommanderMatch } from "@ygo/shared";
import { Gavel } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useT } from "@/i18n/client";
import { actionErrorMessage, type RealtimeSocket } from "@/lib/realtime";

type Counters = { life: string; poison: string; commanderDamage: string[] };

const countersOf = (match: CommanderMatch): Counters[] =>
  match.live.seats.map((s) => ({ life: String(s.life), poison: String(s.poison), commanderDamage: s.commanderDamage.map(String) }));

/** Outils du judge en Commander : correction des compteurs d'un joueur et décision (vainqueur ou partie nulle). */
export function CommanderJudgeTools({
  match,
  canAct,
  socket,
  header,
}: {
  match: CommanderMatch;
  canAct: boolean;
  socket: RealtimeSocket;
  /** Prise en charge / clôture de l'appel (communes aux deux jeux). */
  header: React.ReactNode;
}) {
  const t = useT();
  const [pending, setPending] = useState(false);
  const [counters, setCounters] = useState(() => countersOf(match));
  const editable = match.status === "IN_PROGRESS" || match.status === "AWAITING_CONFIRMATION";

  // Réaligne le formulaire sur l'état réel quand il change.
  const liveKey = JSON.stringify(match.live.seats);
  const [syncedKey, setSyncedKey] = useState(liveKey);
  if (syncedKey !== liveKey) {
    setSyncedKey(liveKey);
    setCounters(countersOf(match));
  }

  async function run(promise: Promise<{ ok: boolean; error?: Parameters<typeof actionErrorMessage>[0] }>, success: string) {
    setPending(true);
    const response = await promise;
    setPending(false);
    if (response.ok) toast.success(success);
    else toast.error(actionErrorMessage(response.error!));
  }

  const update = (seat: number, patch: Partial<Counters>) =>
    setCounters((all) => all.map((c, i) => (i === seat ? { ...c, ...patch } : c)));
  const int = (value: string) => Number.parseInt(value, 10) || 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gavel className="size-4 text-primary" /> {t("judge.room.tools")}
        </CardTitle>
        <CardDescription>{canAct ? t("judge.room.canAct") : t("judge.room.observing")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {header}
        <fieldset disabled={!canAct || pending || !editable} className="flex flex-col gap-5 disabled:opacity-60">
          <span className="text-sm font-medium">{t("judge.room.correct")}</span>
          {match.players.map((player, seat) => (
            <form
              key={player.id}
              className="flex flex-wrap items-end gap-3 rounded-lg border p-3"
              aria-label={t("commander.judgeCountersOf", { name: player.username })}
              onSubmit={(event) => {
                event.preventDefault();
                const c = counters[seat];
                void run(
                  socket.emitWithAck("judge:commander-set", {
                    matchId: match.id,
                    seat,
                    life: int(c.life),
                    poison: int(c.poison),
                    commanderDamage: c.commanderDamage.map(int),
                  }),
                  t("judge.room.corrected"),
                );
              }}
            >
              <span className="w-full text-sm font-medium">{player.username}</span>
              <Field label={t("commander.life")} value={counters[seat].life} signed onChange={(life) => update(seat, { life })} />
              <Field label={t("commander.poison")} value={counters[seat].poison} onChange={(poison) => update(seat, { poison })} />
              {match.players.map((from, fromSeat) =>
                fromSeat === seat ? null : (
                  <Field
                    key={from.id}
                    label={t("commander.commanderDamageFrom", { name: from.username })}
                    value={counters[seat].commanderDamage[fromSeat]}
                    onChange={(value) =>
                      update(seat, { commanderDamage: counters[seat].commanderDamage.map((d, i) => (i === fromSeat ? value : d)) })
                    }
                  />
                ),
              )}
              <Button type="submit" size="sm">
                {t("judge.room.apply")}
              </Button>
            </form>
          ))}

          <section className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{t("judge.room.decision")}</span>
            {[...match.players.map((p) => ({ id: p.id as string | null, label: t("watch.winOf", { name: p.username }) })), { id: null, label: t("commander.draw") }].map(
              (option) => (
                <Button
                  key={option.id ?? "draw"}
                  size="sm"
                  variant={option.id === null ? "secondary" : "destructive"}
                  onClick={() => {
                    if (!window.confirm(t("judge.room.decisionConfirm", { label: option.label }))) return;
                    void run(socket.emitWithAck("judge:commander-decide", { matchId: match.id, winnerId: option.id }), t("judge.room.decided"));
                  }}
                >
                  {option.label}
                </Button>
              ),
            )}
          </section>
        </fieldset>
      </CardContent>
    </Card>
  );
}

function Field({ label, value, signed, onChange }: { label: string; value: string; signed?: boolean; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <input
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(signed ? /[^\d-]/g : /\D/g, "").slice(0, 5))}
        className="h-8 w-24 rounded-md border bg-background px-2 font-mono text-sm text-foreground"
      />
    </label>
  );
}
