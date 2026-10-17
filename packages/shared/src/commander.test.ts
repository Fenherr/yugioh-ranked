import { describe, expect, it } from "vitest";
import { aliveSeats, applyCommanderLive, type CommanderLive, commanderSurvivor, initialCommanderLive, isEliminated } from "./commander-live.ts";
import { type CommanderState, commanderTransition } from "./commander-machine.ts";
import { TIMINGS } from "./constants.ts";
import { commanderRules } from "./games.ts";

const now = new Date("2026-10-18T20:00:00Z");

function apply(live: CommanderLive, action: Parameters<typeof applyCommanderLive>[1]) {
  const result = applyCommanderLive(live, action, now);
  if (!result.ok) throw new Error(result.error);
  return result.live;
}

describe("règles de Commander", () => {
  it("20 PV à 2 joueurs, 40 PV à 3 ou 4 ; 21 dégâts de commandant et 10 poisons dans tous les cas", () => {
    expect(commanderRules(2)).toEqual({ startingLife: 20, commanderDamageLimit: 21, poisonLimit: 10 });
    expect(commanderRules(3).startingLife).toBe(40);
    expect(commanderRules(4).startingLife).toBe(40);
    expect(initialCommanderLive(4).seats.map((s) => s.life)).toEqual([40, 40, 40, 40]);
    expect(initialCommanderLive(2).seats[0]).toEqual({ life: 20, poison: 0, commanderDamage: [0, 0], conceded: false });
  });
});

describe("compteurs d'une partie de Commander", () => {
  it("PV : perte, gain, élimination à 0 et annulation", () => {
    let live = initialCommanderLive(3);
    live = apply(live, { seat: 1, type: "LIFE", amount: -15 });
    expect(live.seats[1].life).toBe(25);
    live = apply(live, { seat: 1, type: "LIFE", amount: -25 });
    expect(isEliminated(live, 1)).toBe(true);
    expect(live.eliminated).toEqual([1]);
    live = apply(live, { seat: 1, type: "UNDO" });
    expect(live.seats[1].life).toBe(25);
    expect(live.eliminated).toEqual([]);
  });

  it("10 poisons éliminent, quels que soient les PV", () => {
    let live = initialCommanderLive(4);
    live = apply(live, { seat: 2, type: "POISON", amount: 9 });
    expect(isEliminated(live, 2)).toBe(false);
    live = apply(live, { seat: 2, type: "POISON", amount: 1 });
    expect(isEliminated(live, 2)).toBe(true);
    expect(live.seats[2].life).toBe(40);
  });

  it("dégâts de commandant : comptés par commandant adverse, retirés des PV, élimination à 21", () => {
    let live = initialCommanderLive(4);
    live = apply(live, { seat: 0, type: "COMMANDER", from: 1, amount: 12 });
    live = apply(live, { seat: 0, type: "COMMANDER", from: 2, amount: 12 });
    expect(live.seats[0].commanderDamage).toEqual([0, 12, 12, 0]);
    expect(live.seats[0].life).toBe(16);
    // 24 au total mais jamais 21 d'un même commandant : toujours en jeu.
    expect(isEliminated(live, 0)).toBe(false);
    live = apply(live, { seat: 0, type: "COMMANDER", from: 1, amount: 9 });
    expect(isEliminated(live, 0)).toBe(true);
    // L'annulation retire les dégâts de commandant et les PV perdus avec eux.
    live = apply(live, { seat: 0, type: "UNDO" });
    expect(live.seats[0]).toMatchObject({ life: 16, commanderDamage: [0, 12, 12, 0] });
    expect(isEliminated(live, 0)).toBe(false);
  });

  it("refuse les saisies invalides : montant nul, commandant de soi-même ou inexistant", () => {
    const live = initialCommanderLive(3);
    expect(applyCommanderLive(live, { seat: 0, type: "LIFE", amount: 0 }, now)).toEqual({ ok: false, error: "INVALID_LP" });
    expect(applyCommanderLive(live, { seat: 0, type: "COMMANDER", from: 0, amount: 3 }, now)).toEqual({ ok: false, error: "INVALID_LP" });
    expect(applyCommanderLive(live, { seat: 0, type: "COMMANDER", from: 5, amount: 3 }, now)).toEqual({ ok: false, error: "INVALID_LP" });
    expect(applyCommanderLive(live, { seat: 4, type: "LIFE", amount: -1 }, now)).toEqual({ ok: false, error: "INVALID_LP" });
    expect(applyCommanderLive(live, { seat: 0, type: "UNDO" }, now)).toEqual({ ok: false, error: "NOTHING_TO_UNDO" });
  });

  it("abandon : définitif, et le dernier joueur en jeu est le survivant", () => {
    let live = initialCommanderLive(3);
    live = apply(live, { seat: 0, type: "CONCEDE" });
    expect(applyCommanderLive(live, { seat: 0, type: "LIFE", amount: 5 }, now)).toEqual({ ok: false, error: "PLAYER_ELIMINATED" });
    expect(commanderSurvivor(live)).toBeNull();
    live = apply(live, { seat: 2, type: "CONCEDE" });
    expect(aliveSeats(live)).toEqual([1]);
    expect(commanderSurvivor(live)).toBe(1);
    expect(live.eliminated).toEqual([0, 2]);
  });

  it("correction par un judge", () => {
    let live = initialCommanderLive(3);
    live = apply(live, { seat: 1, type: "JUDGE_SET", life: 12, poison: 3, commanderDamage: [5, 99, 0] });
    // Les dégâts « de son propre commandant » sont ignorés.
    expect(live.seats[1]).toMatchObject({ life: 12, poison: 3, commanderDamage: [5, 0, 0] });
  });
});

describe("machine à états d'une partie de Commander", () => {
  const base = (seats = ["a", "b", "c"]): CommanderState => ({
    status: "READY_CHECK",
    seats: seats.map((userId) => ({ userId, ready: false })),
    readyDeadline: new Date(now.getTime() + TIMINGS.readyCheck),
    startedAt: null,
    phaseDeadline: null,
    finishedAt: null,
    cancelReason: null,
    declaredById: null,
    declaredWinnerId: null,
    confirmedBy: [],
    winnerId: null,
    conceded: false,
  });
  const run = (state: CommanderState, action: Parameters<typeof commanderTransition>[1], at = now) => {
    const result = commanderTransition(state, action, at, TIMINGS);
    if (!result.ok) throw new Error(result.error);
    const { readyUserId, ...patch } = result.patch;
    const seats = state.seats.map((s) => (s.userId === readyUserId ? { ...s, ready: true } : s));
    return { state: { ...state, ...patch, seats }, timer: result.timer };
  };

  it("la partie commence quand tous les joueurs sont prêts, sans chrono", () => {
    let { state } = run(base(), { type: "READY", userId: "a" });
    ({ state } = run(state, { type: "READY", userId: "b" }));
    expect(state.status).toBe("READY_CHECK");
    const last = run(state, { type: "READY", userId: "c" });
    expect(last.state).toMatchObject({ status: "IN_PROGRESS", startedAt: now });
    expect(last.timer).toBeUndefined();
    expect(commanderTransition(base(), { type: "READY", userId: "z" }, now, TIMINGS)).toEqual({ ok: false, error: "NOT_A_PLAYER" });
  });

  it("ready check manqué : partie annulée", () => {
    const late = new Date(now.getTime() + TIMINGS.readyCheck + 1);
    expect(commanderTransition(base(), { type: "READY_TIMEOUT" }, now, TIMINGS)).toEqual({ ok: false, error: "TOO_EARLY" });
    expect(run(base(), { type: "READY_TIMEOUT" }, late).state).toMatchObject({ status: "CANCELLED", cancelReason: "READY_TIMEOUT" });
  });

  const started = (): CommanderState => ({ ...base(), status: "IN_PROGRESS", startedAt: now, seats: base().seats.map((s) => ({ ...s, ready: true })) });

  it("déclaration : tous les autres joueurs doivent confirmer", () => {
    const declared = run(started(), { type: "DECLARE", userId: "a", winnerId: "b" });
    expect(declared.state).toMatchObject({ status: "AWAITING_CONFIRMATION", declaredWinnerId: "b", confirmedBy: ["a"] });
    expect(declared.timer?.kind).toBe("CONFIRMATION_TIMEOUT");
    expect(commanderTransition(declared.state, { type: "CONFIRM", userId: "a" }, now, TIMINGS)).toEqual({ ok: false, error: "OWN_DECLARATION" });
    const one = run(declared.state, { type: "CONFIRM", userId: "b" });
    expect(one.state.status).toBe("AWAITING_CONFIRMATION");
    const all = run(one.state, { type: "CONFIRM", userId: "c" });
    expect(all.state).toMatchObject({ status: "COMPLETED", winnerId: "b" });
  });

  it("partie nulle, contestation, délai de confirmation", () => {
    const draw = run(started(), { type: "DECLARE", userId: "c", winnerId: null });
    expect(run(draw.state, { type: "DISPUTE", userId: "a" }).state.status).toBe("DISPUTED");
    const late = new Date(draw.state.phaseDeadline!.getTime() + 1);
    expect(run(draw.state, { type: "CONFIRMATION_TIMEOUT" }, late).state).toMatchObject({ status: "COMPLETED", winnerId: null });
    expect(commanderTransition(started(), { type: "DECLARE", userId: "a", winnerId: "z" }, now, TIMINGS)).toEqual({
      ok: false,
      error: "INVALID_DECLARATION",
    });
  });

  it("dernier en jeu, décision d'un judge, arbitrage d'un litige", () => {
    expect(run(started(), { type: "LAST_STANDING", winnerId: "c" }).state).toMatchObject({ status: "COMPLETED", winnerId: "c", conceded: true });
    expect(run(started(), { type: "JUDGE_DECISION", winnerId: "a" }).state).toMatchObject({ status: "COMPLETED", winnerId: "a" });
    const disputed = { ...started(), status: "DISPUTED" as const };
    expect(run(disputed, { type: "ADMIN_RESOLVE", resolution: { winnerId: null } }).state).toMatchObject({ status: "COMPLETED", winnerId: null });
    expect(run(disputed, { type: "ADMIN_RESOLVE", resolution: "CANCEL" }).state).toMatchObject({ status: "CANCELLED", cancelReason: "ADMIN" });
  });
});
