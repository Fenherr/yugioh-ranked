import { describe, expect, it } from "vitest";
import { TIMINGS } from "./constants.ts";
import { type MatchAction, type MatchState, transition, type Transition } from "./match-machine.ts";

const P1 = "alice";
const P2 = "bob";
const T0 = new Date("2026-10-13T20:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60_000;

function base(overrides: Partial<MatchState> = {}): MatchState {
  return {
    status: "READY_CHECK",
    player1Id: P1,
    player2Id: P2,
    player1Ready: false,
    player2Ready: false,
    timeExpired: false,
    conceded: false,
    readyDeadline: at(2 * MIN),
    startedAt: null,
    endsAt: null,
    phaseDeadline: null,
    finishedAt: null,
    outcome: null,
    cancelReason: null,
    declaredById: null,
    declaredOutcome: null,
    score: null,
    diceWinnerId: null,
    ...overrides,
  };
}

/** Applique une suite d'actions en vérifiant que chacune réussit. */
function run(state: MatchState, steps: [MatchAction, Date][]) {
  let current = state;
  let last: Transition | undefined;
  for (const [action, now] of steps) {
    last = transition(current, action, now, TIMINGS);
    if (!last.ok) throw new Error(`${action.type} a échoué : ${last.error}`);
    current = { ...current, ...last.patch };
  }
  return { state: current, last: last! };
}

const inProgress = () =>
  run(base(), [
    [{ type: "READY", userId: P1 }, at(10_000)],
    [{ type: "READY", userId: P2 }, at(20_000)],
  ]).state;

describe("ready check", () => {
  it("démarre le chrono de 50 min quand les deux joueurs sont prêts", () => {
    const first = transition(base(), { type: "READY", userId: P1 }, at(10_000), TIMINGS);
    expect(first).toEqual({ ok: true, patch: { player1Ready: true } });

    const { state, last } = run(base(), [
      [{ type: "READY", userId: P1 }, at(10_000)],
      [{ type: "READY", userId: P2 }, at(20_000)],
    ]);
    expect(state.status).toBe("IN_PROGRESS");
    expect(state.startedAt).toEqual(at(20_000));
    expect(state.endsAt).toEqual(at(20_000 + 50 * MIN));
    expect(last.ok && last.timer).toEqual({ kind: "TIME_UP", at: at(20_000 + 50 * MIN) });
  });

  it("refuse un double « prêt » et les non-joueurs", () => {
    const state = base({ player1Ready: true });
    expect(transition(state, { type: "READY", userId: P1 }, at(1), TIMINGS)).toEqual({ ok: false, error: "ALREADY_READY" });
    expect(transition(state, { type: "READY", userId: "eve" }, at(1), TIMINGS)).toEqual({ ok: false, error: "NOT_A_PLAYER" });
  });

  it("annule sans classement si un joueur n'est pas prêt au bout de 2 min", () => {
    const state = base({ player1Ready: true });
    expect(transition(state, { type: "READY_TIMEOUT" }, at(MIN), TIMINGS)).toEqual({ ok: false, error: "TOO_EARLY" });
    const result = transition(state, { type: "READY_TIMEOUT" }, at(2 * MIN), TIMINGS);
    expect(result).toMatchObject({ ok: true, patch: { status: "CANCELLED", cancelReason: "READY_TIMEOUT" } });
    expect(result.ok && result.rated).toBeUndefined();
  });

  it("ignore le minuteur si le match a déjà démarré", () => {
    expect(transition(inProgress(), { type: "READY_TIMEOUT" }, at(3 * MIN), TIMINGS)).toEqual({
      ok: false,
      error: "WRONG_STATUS",
    });
  });
});

describe("déclaration et confirmation", () => {
  const declareWin = (userId: string, score: "2-0" | "2-1" = "2-1"): MatchAction => ({
    type: "DECLARE",
    userId,
    claim: "WIN",
    score,
    diceWinnerId: P2,
  });

  it("le gagnant déclare pendant le match, l'adversaire confirme", () => {
    const { state, last } = run(inProgress(), [
      [declareWin(P1), at(30 * MIN)],
      [{ type: "CONFIRM", userId: P2 }, at(31 * MIN)],
    ]);
    expect(state).toMatchObject({ status: "COMPLETED", outcome: "P1_WIN", score: "2-1", diceWinnerId: P2 });
    expect(last.ok && last.rated).toBe("P1_WIN");
  });

  it("le déclarant ne peut pas confirmer sa propre déclaration", () => {
    const { state } = run(inProgress(), [[declareWin(P1), at(30 * MIN)]]);
    expect(transition(state, { type: "CONFIRM", userId: P1 }, at(31 * MIN), TIMINGS)).toEqual({
      ok: false,
      error: "OWN_DECLARATION",
    });
  });

  it("sans réponse sous 5 min, la déclaration est validée", () => {
    const { state } = run(inProgress(), [[declareWin(P2, "2-0"), at(30 * MIN)]]);
    expect(state.phaseDeadline).toEqual(at(35 * MIN));
    expect(transition(state, { type: "CONFIRMATION_TIMEOUT" }, at(34 * MIN), TIMINGS)).toEqual({
      ok: false,
      error: "TOO_EARLY",
    });
    const result = transition(state, { type: "CONFIRMATION_TIMEOUT" }, at(35 * MIN), TIMINGS);
    expect(result).toMatchObject({ ok: true, patch: { status: "COMPLETED", outcome: "P2_WIN" }, rated: "P2_WIN" });
  });

  it("une contestation envoie le match en litige, que l'admin tranche", () => {
    const { state } = run(inProgress(), [
      [declareWin(P1), at(30 * MIN)],
      [{ type: "DISPUTE", userId: P2 }, at(31 * MIN)],
    ]);
    expect(state.status).toBe("DISPUTED");
    expect(transition(state, { type: "CONFIRMATION_TIMEOUT" }, at(40 * MIN), TIMINGS).ok).toBe(false);

    const win = transition(state, { type: "ADMIN_RESOLVE", resolution: "P2_WIN" }, at(60 * MIN), TIMINGS);
    expect(win).toMatchObject({ ok: true, patch: { status: "COMPLETED", outcome: "P2_WIN" }, rated: "P2_WIN" });
    const cancelled = transition(state, { type: "ADMIN_RESOLVE", resolution: "CANCEL" }, at(60 * MIN), TIMINGS);
    expect(cancelled).toMatchObject({ ok: true, patch: { status: "CANCELLED", cancelReason: "ADMIN" } });
  });

  it("refuse un score invalide ou un joueur du dé inconnu", () => {
    const state = inProgress();
    const badScore = { type: "DECLARE", userId: P1, claim: "WIN", score: "1-0", diceWinnerId: P1 } as unknown as MatchAction;
    expect(transition(state, badScore, at(MIN), TIMINGS)).toEqual({ ok: false, error: "INVALID_DECLARATION" });
    const badDice: MatchAction = { type: "DECLARE", userId: P1, claim: "WIN", score: "2-0", diceWinnerId: "eve" };
    expect(transition(state, badDice, at(MIN), TIMINGS)).toEqual({ ok: false, error: "INVALID_DECLARATION" });
  });

  it("« pas de vainqueur » n'est possible qu'après la fin du temps", () => {
    const noWinner: MatchAction = { type: "DECLARE", userId: P1, claim: "NO_WINNER", diceWinnerId: P1 };
    expect(transition(inProgress(), noWinner, at(MIN), TIMINGS)).toEqual({ ok: false, error: "INVALID_DECLARATION" });

    const finishedEarly = run(inProgress(), [[{ type: "FINISH", userId: P1 }, at(40 * MIN)]]).state;
    expect(transition(finishedEarly, noWinner, at(41 * MIN), TIMINGS)).toEqual({
      ok: false,
      error: "INVALID_DECLARATION",
    });

    const timeUp = run(inProgress(), [[{ type: "TIME_UP" }, at(20_000 + 50 * MIN)]]).state;
    const { state } = run(timeUp, [
      [noWinner, at(51 * MIN)],
      [{ type: "CONFIRM", userId: P2 }, at(52 * MIN)],
    ]);
    expect(state).toMatchObject({ status: "COMPLETED", outcome: "DOUBLE_LOSS" });
  });
});

describe("fin du temps et saisie du résultat", () => {
  const endsAt = at(20_000 + 50 * MIN);

  it("le chrono ne peut pas expirer en avance", () => {
    expect(transition(inProgress(), { type: "TIME_UP" }, at(49 * MIN), TIMINGS)).toEqual({ ok: false, error: "TOO_EARLY" });
  });

  it("à 50 min, passage en saisie ; sans saisie sous 5 min → défaite des deux", () => {
    const { state, last } = run(inProgress(), [[{ type: "TIME_UP" }, endsAt]]);
    expect(state).toMatchObject({ status: "RESULT_ENTRY", timeExpired: true });
    expect(last.ok && last.timer?.kind).toBe("RESULT_TIMEOUT");

    const result = transition(state, { type: "RESULT_TIMEOUT" }, new Date(endsAt.getTime() + 5 * MIN), TIMINGS);
    expect(result).toMatchObject({ ok: true, patch: { status: "COMPLETED", outcome: "DOUBLE_LOSS" }, rated: "DOUBLE_LOSS" });
  });

  it("match terminé avant le chrono et sans saisie sous 5 min → annulation", () => {
    const { state } = run(inProgress(), [[{ type: "FINISH", userId: P2 }, at(40 * MIN)]]);
    expect(state).toMatchObject({ status: "RESULT_ENTRY", timeExpired: false });
    const result = transition(state, { type: "RESULT_TIMEOUT" }, at(45 * MIN), TIMINGS);
    expect(result).toMatchObject({ ok: true, patch: { status: "CANCELLED", cancelReason: "NO_RESULT" } });
    expect(result.ok && result.rated).toBeUndefined();
  });

  it("un vainqueur peut encore déclarer pendant la saisie", () => {
    const { state } = run(inProgress(), [
      [{ type: "TIME_UP" }, endsAt],
      [{ type: "DECLARE", userId: P1, claim: "WIN", score: "2-1", diceWinnerId: P1 }, new Date(endsAt.getTime() + MIN)],
    ]);
    expect(state.status).toBe("AWAITING_CONFIRMATION");
    // Le minuteur de saisie, devenu obsolète, est ignoré.
    expect(transition(state, { type: "RESULT_TIMEOUT" }, new Date(endsAt.getTime() + 5 * MIN), TIMINGS).ok).toBe(false);
  });

  it("le chrono qui expire après une déclaration est ignoré", () => {
    const { state } = run(inProgress(), [
      [{ type: "DECLARE", userId: P1, claim: "WIN", score: "2-0", diceWinnerId: P1 }, at(49 * MIN)],
    ]);
    expect(transition(state, { type: "TIME_UP" }, endsAt, TIMINGS)).toEqual({ ok: false, error: "WRONG_STATUS" });
  });
});

describe("abandon", () => {
  it("donne la victoire immédiate à l'adversaire", () => {
    const result = transition(inProgress(), { type: "CONCEDE", userId: P1 }, at(10 * MIN), TIMINGS);
    expect(result).toMatchObject({ ok: true, patch: { status: "COMPLETED", outcome: "P2_WIN", conceded: true }, rated: "P2_WIN" });
  });

  it("n'est pas possible avant le début du match", () => {
    expect(transition(base(), { type: "CONCEDE", userId: P1 }, at(1), TIMINGS)).toEqual({ ok: false, error: "WRONG_STATUS" });
  });
});

describe("administration", () => {
  it("l'admin peut annuler un match à toute phase non terminée, sans classement", () => {
    for (const state of [base(), inProgress(), run(inProgress(), [[{ type: "FINISH", userId: P1 }, at(MIN)]]).state]) {
      const result = transition(state, { type: "ADMIN_CANCEL" }, at(2 * MIN), TIMINGS);
      expect(result).toMatchObject({ ok: true, patch: { status: "CANCELLED", cancelReason: "ADMIN" } });
      expect(result.ok && result.rated).toBeUndefined();
    }
  });

  it("un match terminé ne peut plus être annulé", () => {
    const done = run(inProgress(), [[{ type: "CONCEDE", userId: P1 }, at(MIN)]]).state;
    expect(transition(done, { type: "ADMIN_CANCEL" }, at(2 * MIN), TIMINGS)).toEqual({ ok: false, error: "WRONG_STATUS" });
  });

  it("la défaite des deux joueurs peut aussi être prononcée sur un litige", () => {
    const disputed = run(inProgress(), [
      [{ type: "DECLARE", userId: P1, claim: "WIN", score: "2-0", diceWinnerId: P1 }, at(MIN)],
      [{ type: "DISPUTE", userId: P2 }, at(2 * MIN)],
    ]).state;
    const result = transition(disputed, { type: "ADMIN_RESOLVE", resolution: "DOUBLE_LOSS" }, at(3 * MIN), TIMINGS);
    expect(result).toMatchObject({ ok: true, patch: { status: "COMPLETED", outcome: "DOUBLE_LOSS" }, rated: "DOUBLE_LOSS" });
  });
});

describe("judge", () => {
  it("accorde du temps additionnel : le chrono est repoussé", () => {
    const state = inProgress();
    const result = transition(state, { type: "JUDGE_EXTEND", ms: 3 * MIN }, at(10 * MIN), TIMINGS);
    expect(result).toMatchObject({ ok: true, patch: { endsAt: new Date(state.endsAt!.getTime() + 3 * MIN) } });
    expect(result.ok && result.timer).toEqual({ kind: "TIME_UP", at: new Date(state.endsAt!.getTime() + 3 * MIN) });
    // L'ancien minuteur, devenu trop tôt, est ignoré.
    const extended = { ...state, ...(result.ok ? result.patch : {}) };
    expect(transition(extended, { type: "TIME_UP" }, state.endsAt!, TIMINGS)).toEqual({ ok: false, error: "TOO_EARLY" });
  });

  it("plafonne le temps additionnel cumulé à 15 minutes", () => {
    const { state } = run(inProgress(), [
      [{ type: "JUDGE_EXTEND", ms: 5 * MIN }, at(MIN)],
      [{ type: "JUDGE_EXTEND", ms: 5 * MIN }, at(2 * MIN)],
      [{ type: "JUDGE_EXTEND", ms: 5 * MIN }, at(3 * MIN)],
    ]);
    expect(transition(state, { type: "JUDGE_EXTEND", ms: MIN }, at(4 * MIN), TIMINGS)).toEqual({ ok: false, error: "EXTENSION_LIMIT" });
    expect(transition(base(), { type: "JUDGE_EXTEND", ms: MIN }, at(MIN), TIMINGS)).toEqual({ ok: false, error: "WRONG_STATUS" });
  });

  it("attribue le match : fin immédiate et cotes mises à jour", () => {
    const result = transition(inProgress(), { type: "JUDGE_DECISION", outcome: "P2_WIN" }, at(MIN), TIMINGS);
    expect(result).toMatchObject({ ok: true, patch: { status: "COMPLETED", outcome: "P2_WIN" }, rated: "P2_WIN" });
    const awaiting = run(inProgress(), [[{ type: "DECLARE", userId: P1, claim: "WIN", score: "2-0", diceWinnerId: P1 }, at(MIN)]]).state;
    expect(transition(awaiting, { type: "JUDGE_DECISION", outcome: "DOUBLE_LOSS" }, at(2 * MIN), TIMINGS)).toMatchObject({ ok: true, rated: "DOUBLE_LOSS" });
    expect(transition(base(), { type: "JUDGE_DECISION", outcome: "P1_WIN" }, at(MIN), TIMINGS)).toEqual({ ok: false, error: "WRONG_STATUS" });
  });
});
