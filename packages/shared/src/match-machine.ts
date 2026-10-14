// Machine à états d'un match : fonction pure, sans I/O.
// Le serveur temps réel applique le résultat en base (avec verrou optimiste) et programme les minuteurs.

import { JUDGE_EXTENSION_MAX_MS, type Timings } from "./constants.ts";

export type MatchStatus =
  | "READY_CHECK"
  | "IN_PROGRESS"
  | "RESULT_ENTRY"
  | "AWAITING_CONFIRMATION"
  | "DISPUTED"
  | "COMPLETED"
  | "CANCELLED";

export type MatchOutcome = "P1_WIN" | "P2_WIN" | "DOUBLE_LOSS";
export type CancelReason = "READY_TIMEOUT" | "NO_RESULT" | "ADMIN";
export type Score = "2-0" | "2-1";

/** Les champs d'un match dont dépend la machine à états. */
export type MatchState = {
  status: MatchStatus;
  player1Id: string;
  player2Id: string;
  player1Ready: boolean;
  player2Ready: boolean;
  timeExpired: boolean;
  conceded: boolean;
  readyDeadline: Date;
  startedAt: Date | null;
  endsAt: Date | null;
  phaseDeadline: Date | null;
  finishedAt: Date | null;
  outcome: MatchOutcome | null;
  cancelReason: CancelReason | null;
  declaredById: string | null;
  declaredOutcome: MatchOutcome | null;
  score: Score | null;
  diceWinnerId: string | null;
};

export type MatchAction =
  | { type: "READY"; userId: string }
  /** Le déclarant affirme avoir gagné (`WIN`) ou, après la fin du temps, qu'il n'y a pas de vainqueur (`NO_WINNER`). */
  | { type: "DECLARE"; userId: string; claim: "WIN"; score: Score; diceWinnerId: string }
  | { type: "DECLARE"; userId: string; claim: "NO_WINNER"; diceWinnerId: string }
  | { type: "CONFIRM"; userId: string }
  | { type: "DISPUTE"; userId: string }
  | { type: "CONCEDE"; userId: string }
  /** « Match terminé » : passe en saisie du résultat avant la fin du chrono. */
  | { type: "FINISH"; userId: string }
  | { type: "ADMIN_RESOLVE"; resolution: MatchOutcome | "CANCEL" }
  /** Annulation par un administrateur d'un match non terminé (match bloqué, joueur suspendu…). */
  | { type: "ADMIN_CANCEL" }
  /** Temps additionnel accordé par un judge (le chrono est repoussé). */
  | { type: "JUDGE_EXTEND"; ms: number }
  /** Décision d'un judge sur l'issue du match (infraction grave…) : le match se termine et les cotes sont mises à jour. */
  | { type: "JUDGE_DECISION"; outcome: MatchOutcome }
  // Minuteurs (déclenchés par le serveur)
  | { type: "READY_TIMEOUT" }
  | { type: "TIME_UP" }
  | { type: "RESULT_TIMEOUT" }
  | { type: "CONFIRMATION_TIMEOUT" };

export type TimerKind = "READY_TIMEOUT" | "TIME_UP" | "RESULT_TIMEOUT" | "CONFIRMATION_TIMEOUT";

export type TransitionError =
  | "EXTENSION_LIMIT"
  | "NOT_A_PLAYER"
  | "WRONG_STATUS"
  | "ALREADY_READY"
  | "TOO_EARLY"
  | "INVALID_DECLARATION"
  | "OWN_DECLARATION"
  | "NOT_DECLARER_OPPONENT";

export type Transition =
  | {
      ok: true;
      /** Champs modifiés (à fusionner dans l'état). */
      patch: Partial<MatchState>;
      /** Minuteur à programmer pour la nouvelle phase. */
      timer?: { kind: TimerKind; at: Date };
      /** Le match vient de se terminer avec ce résultat : il faut mettre à jour les cotes. */
      rated?: MatchOutcome;
    }
  | { ok: false; error: TransitionError };

const FINAL: MatchStatus[] = ["COMPLETED", "CANCELLED"];

export function isFinal(status: MatchStatus) {
  return FINAL.includes(status);
}

export function playerSlot(state: MatchState, userId: string): 1 | 2 | null {
  if (userId === state.player1Id) return 1;
  if (userId === state.player2Id) return 2;
  return null;
}

function winOf(slot: 1 | 2): MatchOutcome {
  return slot === 1 ? "P1_WIN" : "P2_WIN";
}

function complete(outcome: MatchOutcome, now: Date, extra: Partial<MatchState> = {}): Transition {
  return {
    ok: true,
    patch: { status: "COMPLETED", outcome, finishedAt: now, phaseDeadline: null, ...extra },
    rated: outcome,
  };
}

function cancel(reason: CancelReason, now: Date): Transition {
  return { ok: true, patch: { status: "CANCELLED", cancelReason: reason, finishedAt: now, phaseDeadline: null } };
}

const fail = (error: TransitionError): Transition => ({ ok: false, error });

export function transition(state: MatchState, action: MatchAction, now: Date, timings: Timings): Transition {
  const slot = "userId" in action ? playerSlot(state, action.userId) : null;
  if ("userId" in action && slot === null) return fail("NOT_A_PLAYER");

  switch (action.type) {
    case "READY": {
      if (state.status !== "READY_CHECK") return fail("WRONG_STATUS");
      const alreadyReady = slot === 1 ? state.player1Ready : state.player2Ready;
      if (alreadyReady) return fail("ALREADY_READY");
      const patch: Partial<MatchState> = slot === 1 ? { player1Ready: true } : { player2Ready: true };
      const otherReady = slot === 1 ? state.player2Ready : state.player1Ready;
      if (!otherReady) return { ok: true, patch };
      const endsAt = new Date(now.getTime() + timings.match);
      return {
        ok: true,
        patch: { ...patch, status: "IN_PROGRESS", startedAt: now, endsAt },
        timer: { kind: "TIME_UP", at: endsAt },
      };
    }

    case "READY_TIMEOUT":
      if (state.status !== "READY_CHECK") return fail("WRONG_STATUS");
      if (now < state.readyDeadline) return fail("TOO_EARLY");
      return cancel("READY_TIMEOUT", now);

    case "FINISH": {
      if (state.status !== "IN_PROGRESS") return fail("WRONG_STATUS");
      const phaseDeadline = new Date(now.getTime() + timings.resultEntry);
      return {
        ok: true,
        patch: { status: "RESULT_ENTRY", timeExpired: false, phaseDeadline },
        timer: { kind: "RESULT_TIMEOUT", at: phaseDeadline },
      };
    }

    case "TIME_UP": {
      if (state.status !== "IN_PROGRESS") return fail("WRONG_STATUS");
      if (state.endsAt && now < state.endsAt) return fail("TOO_EARLY");
      const phaseDeadline = new Date(now.getTime() + timings.resultEntry);
      return {
        ok: true,
        patch: { status: "RESULT_ENTRY", timeExpired: true, phaseDeadline },
        timer: { kind: "RESULT_TIMEOUT", at: phaseDeadline },
      };
    }

    case "RESULT_TIMEOUT":
      if (state.status !== "RESULT_ENTRY") return fail("WRONG_STATUS");
      if (state.phaseDeadline && now < state.phaseDeadline) return fail("TOO_EARLY");
      // Temps écoulé sans vainqueur déclaré : défaite des deux. Sinon (match fini avant le chrono) : annulation.
      return state.timeExpired ? complete("DOUBLE_LOSS", now) : cancel("NO_RESULT", now);

    case "DECLARE": {
      if (state.status !== "IN_PROGRESS" && state.status !== "RESULT_ENTRY") return fail("WRONG_STATUS");
      if (playerSlot(state, action.diceWinnerId) === null) return fail("INVALID_DECLARATION");
      let declaredOutcome: MatchOutcome;
      if (action.claim === "WIN") {
        if (action.score !== "2-0" && action.score !== "2-1") return fail("INVALID_DECLARATION");
        declaredOutcome = winOf(slot!);
      } else {
        // « Pas de vainqueur » n'a de sens qu'une fois le temps écoulé.
        if (state.status !== "RESULT_ENTRY" || !state.timeExpired) return fail("INVALID_DECLARATION");
        declaredOutcome = "DOUBLE_LOSS";
      }
      const phaseDeadline = new Date(now.getTime() + timings.confirmation);
      return {
        ok: true,
        patch: {
          status: "AWAITING_CONFIRMATION",
          declaredById: action.userId,
          declaredOutcome,
          score: action.claim === "WIN" ? action.score : null,
          diceWinnerId: action.diceWinnerId,
          phaseDeadline,
        },
        timer: { kind: "CONFIRMATION_TIMEOUT", at: phaseDeadline },
      };
    }

    case "CONFIRM":
    case "DISPUTE": {
      if (state.status !== "AWAITING_CONFIRMATION") return fail("WRONG_STATUS");
      if (action.userId === state.declaredById) return fail("OWN_DECLARATION");
      if (action.type === "CONFIRM") return complete(state.declaredOutcome!, now);
      return { ok: true, patch: { status: "DISPUTED", phaseDeadline: null } };
    }

    case "CONFIRMATION_TIMEOUT":
      if (state.status !== "AWAITING_CONFIRMATION") return fail("WRONG_STATUS");
      if (state.phaseDeadline && now < state.phaseDeadline) return fail("TOO_EARLY");
      // Sans réponse de l'adversaire, la déclaration est validée.
      return complete(state.declaredOutcome!, now);

    case "CONCEDE":
      if (state.status !== "IN_PROGRESS" && state.status !== "RESULT_ENTRY") return fail("WRONG_STATUS");
      return complete(winOf(slot === 1 ? 2 : 1), now, { conceded: true });

    case "ADMIN_RESOLVE":
      if (state.status !== "DISPUTED") return fail("WRONG_STATUS");
      return action.resolution === "CANCEL" ? cancel("ADMIN", now) : complete(action.resolution, now);

    case "ADMIN_CANCEL":
      if (isFinal(state.status)) return fail("WRONG_STATUS");
      return cancel("ADMIN", now);

    case "JUDGE_EXTEND": {
      if (state.status !== "IN_PROGRESS" || !state.endsAt || !state.startedAt) return fail("WRONG_STATUS");
      if (!Number.isInteger(action.ms) || action.ms <= 0) return fail("INVALID_DECLARATION");
      const extended = state.endsAt.getTime() - state.startedAt.getTime() - timings.match;
      if (extended + action.ms > JUDGE_EXTENSION_MAX_MS) return fail("EXTENSION_LIMIT");
      const endsAt = new Date(state.endsAt.getTime() + action.ms);
      return { ok: true, patch: { endsAt }, timer: { kind: "TIME_UP", at: endsAt } };
    }

    case "JUDGE_DECISION":
      if (!["IN_PROGRESS", "RESULT_ENTRY", "AWAITING_CONFIRMATION"].includes(state.status)) return fail("WRONG_STATUS");
      if (!["P1_WIN", "P2_WIN", "DOUBLE_LOSS"].includes(action.outcome)) return fail("INVALID_DECLARATION");
      return complete(action.outcome, now);
  }
}
