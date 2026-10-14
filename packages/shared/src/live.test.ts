import { describe, expect, it } from "vitest";
import { applyLive, initialLiveState, type LiveAction, type LiveState, liveWinner } from "./live.ts";

const NOW = new Date("2026-10-14T10:00:00Z");

function run(actions: LiveAction[], state = initialLiveState()): LiveState {
  for (const action of actions) {
    const result = applyLive(state, action, NOW);
    if (!result.ok) throw new Error(`${action.type} : ${result.error}`);
    state = result.state;
  }
  return state;
}

describe("points de vie", () => {
  it("applique pertes, gains, valeur fixe et division par deux", () => {
    const state = run([
      { type: "LP", slot: 0, op: { kind: "delta", amount: -1000 } },
      { type: "LP", slot: 0, op: { kind: "delta", amount: 500 } },
      { type: "LP", slot: 1, op: { kind: "set", value: 3000 } },
      { type: "LP", slot: 1, op: { kind: "halve" } },
    ]);
    expect(state.lp).toEqual([7500, 1500]);
    expect(state.history.map((e) => [e.slot, e.before, e.after])).toEqual([
      [0, 8000, 7000],
      [0, 7000, 7500],
      [1, 8000, 3000],
      [1, 3000, 1500],
    ]);
  });

  it("ne descend pas sous 0", () => {
    expect(run([{ type: "LP", slot: 0, op: { kind: "delta", amount: -9000 } }]).lp[0]).toBe(0);
  });

  it("refuse les valeurs invalides", () => {
    const state = initialLiveState();
    for (const op of [
      { kind: "delta", amount: 0 },
      { kind: "delta", amount: 1.5 },
      { kind: "delta", amount: 200_000 },
      { kind: "set", value: -1 },
      { kind: "set", value: Number.NaN },
    ] as const) {
      expect(applyLive(state, { type: "LP", slot: 0, op }, NOW)).toEqual({ ok: false, error: "INVALID_LP" });
    }
  });

  it("annule sa propre dernière modification, pas celle de l'adversaire", () => {
    const state = run([
      { type: "LP", slot: 0, op: { kind: "delta", amount: -1000 } },
      { type: "LP", slot: 1, op: { kind: "delta", amount: -2000 } },
      { type: "LP", slot: 0, op: { kind: "delta", amount: -500 } },
      { type: "LP_UNDO", slot: 0 },
    ]);
    expect(state.lp).toEqual([7000, 6000]);
    expect(run([{ type: "LP_UNDO", slot: 0 }], state).lp).toEqual([8000, 6000]);
    expect(applyLive(run([{ type: "LP_UNDO", slot: 0 }], state), { type: "LP_UNDO", slot: 0 }, NOW)).toEqual({
      ok: false,
      error: "NOTHING_TO_UNDO",
    });
  });
});

describe("manches", () => {
  it("une manche perdue donne le point à l'adversaire et remet les PV à 8000", () => {
    const state = run([
      { type: "LP", slot: 0, op: { kind: "set", value: 0 } },
      { type: "GAME_LOST", slot: 0 },
    ]);
    expect(state).toMatchObject({ game: 2, games: [0, 1], lp: [8000, 8000] });
    // L'historique de la manche 1 ne peut plus être annulé depuis la manche 2.
    expect(applyLive(state, { type: "LP_UNDO", slot: 0 }, NOW)).toEqual({ ok: false, error: "NOTHING_TO_UNDO" });
  });

  it("deux manches gagnées désignent le vainqueur et figent les PV", () => {
    const state = run([
      { type: "GAME_LOST", slot: 1 },
      { type: "GAME_LOST", slot: 0 },
      { type: "LP", slot: 1, op: { kind: "set", value: 0 } },
      { type: "GAME_LOST", slot: 1 },
    ]);
    expect(state.games).toEqual([2, 1]);
    expect(liveWinner(state)).toBe(0);
    expect(applyLive(state, { type: "LP", slot: 0, op: { kind: "delta", amount: -100 } }, NOW)).toEqual({
      ok: false,
      error: "MATCH_DECIDED",
    });
    expect(applyLive(state, { type: "GAME_LOST", slot: 0 }, NOW).ok).toBe(false);
  });

  it("le perdant peut annuler une manche concédée par erreur", () => {
    const conceded = run([
      { type: "LP", slot: 0, op: { kind: "delta", amount: -3000 } },
      { type: "GAME_LOST", slot: 0 },
    ]);
    expect(applyLive(conceded, { type: "GAME_UNDO", slot: 1 }, NOW).ok).toBe(false);
    const restored = run([{ type: "GAME_UNDO", slot: 0 }], conceded);
    expect(restored).toMatchObject({ game: 1, games: [0, 0], lp: [5000, 8000] });
  });

  it("l'annulation n'est plus possible une fois la manche suivante commencée", () => {
    const state = run([
      { type: "GAME_LOST", slot: 0 },
      { type: "LP", slot: 1, op: { kind: "delta", amount: -800 } },
    ]);
    expect(applyLive(state, { type: "GAME_UNDO", slot: 0 }, NOW)).toEqual({ ok: false, error: "NOTHING_TO_UNDO" });
  });
});

describe("correction par un judge", () => {
  it("fixe PV et manches des deux joueurs, avec trace dans l'historique", () => {
    const state = run([{ type: "LP", slot: 0, op: { kind: "delta", amount: -3000 } }]);
    const fixed = run([{ type: "JUDGE_SET", lp: [6000, 4500], games: [1, 0] }], state);
    expect(fixed).toMatchObject({ lp: [6000, 4500], games: [1, 0], game: 2 });
    expect(fixed.history.slice(-2).map((e) => [e.slot, e.before, e.after])).toEqual([
      [0, 5000, 6000],
      [1, 8000, 4500],
    ]);
  });

  it("peut désigner le vainqueur du Bo3", () => {
    expect(liveWinner(run([{ type: "JUDGE_SET", lp: [8000, 8000], games: [0, 2] }]))).toBe(1);
  });

  it("refuse des valeurs impossibles", () => {
    for (const action of [
      { type: "JUDGE_SET", lp: [-1, 8000], games: [0, 0] },
      { type: "JUDGE_SET", lp: [8000, 8000], games: [3, 0] },
      { type: "JUDGE_SET", lp: [8000, 8000], games: [2, 2] },
    ] as const) {
      expect(applyLive(initialLiveState(), action as LiveAction, NOW)).toEqual({ ok: false, error: "INVALID_LP" });
    }
  });
});
