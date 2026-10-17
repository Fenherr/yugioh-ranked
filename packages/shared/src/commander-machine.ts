// Machine à états d'une partie de Commander (2 à 4 joueurs, une seule partie, sans chrono) : fonction pure.
// Même cycle que le duel Yu-Gi-Oh! (ready check, déclaration, confirmation, litige), adapté à plusieurs joueurs.

import type { Timings } from "./constants.ts";
import type { CancelReason, MatchStatus, TimerKind, TransitionError } from "./match-machine.ts";

export type CommanderState = {
  status: MatchStatus;
  /** Joueurs dans l'ordre des sièges. */
  seats: { userId: string; ready: boolean }[];
  readyDeadline: Date;
  startedAt: Date | null;
  phaseDeadline: Date | null;
  finishedAt: Date | null;
  cancelReason: CancelReason | null;
  /** Déclaration en attente : auteur, vainqueur annoncé (null = partie nulle) et joueurs l'ayant confirmée. */
  declaredById: string | null;
  declaredWinnerId: string | null;
  confirmedBy: string[];
  /** Issue : vainqueur (null avec le statut COMPLETED = partie nulle). */
  winnerId: string | null;
  conceded: boolean;
};

export type CommanderAction =
  | { type: "READY"; userId: string }
  /** Un joueur annonce le vainqueur (`winnerId`) ou une partie nulle (`null`). */
  | { type: "DECLARE"; userId: string; winnerId: string | null }
  | { type: "CONFIRM"; userId: string }
  | { type: "DISPUTE"; userId: string }
  /** Tous les autres joueurs ont abandonné : le dernier en jeu gagne. */
  | { type: "LAST_STANDING"; winnerId: string }
  | { type: "ADMIN_RESOLVE"; resolution: { winnerId: string | null } | "CANCEL" }
  | { type: "ADMIN_CANCEL" }
  | { type: "JUDGE_DECISION"; winnerId: string | null }
  | { type: "READY_TIMEOUT" }
  | { type: "CONFIRMATION_TIMEOUT" };

/** Champs du match modifiés par une transition, plus le siège qui vient de se déclarer prêt. */
export type CommanderPatch = Partial<Omit<CommanderState, "seats">> & { readyUserId?: string };

export type CommanderTransition =
  | { ok: true; patch: CommanderPatch; timer?: { kind: TimerKind; at: Date } }
  | { ok: false; error: TransitionError };

const fail = (error: TransitionError): CommanderTransition => ({ ok: false, error });

function complete(winnerId: string | null, now: Date, extra: CommanderPatch = {}): CommanderTransition {
  return { ok: true, patch: { status: "COMPLETED", winnerId, finishedAt: now, phaseDeadline: null, ...extra } };
}

function cancel(reason: CancelReason, now: Date): CommanderTransition {
  return { ok: true, patch: { status: "CANCELLED", cancelReason: reason, finishedAt: now, phaseDeadline: null } };
}

export function commanderTransition(state: CommanderState, action: CommanderAction, now: Date, timings: Timings): CommanderTransition {
  const isPlayer = (userId: string | null) => userId !== null && state.seats.some((s) => s.userId === userId);
  if ("userId" in action && !isPlayer(action.userId)) return fail("NOT_A_PLAYER");

  switch (action.type) {
    case "READY": {
      if (state.status !== "READY_CHECK") return fail("WRONG_STATUS");
      const seat = state.seats.find((s) => s.userId === action.userId)!;
      if (seat.ready) return fail("ALREADY_READY");
      const othersReady = state.seats.every((s) => s.userId === action.userId || s.ready);
      if (!othersReady) return { ok: true, patch: { readyUserId: action.userId } };
      // Pas de chrono en Commander : la partie dure le temps qu'il faut.
      return { ok: true, patch: { readyUserId: action.userId, status: "IN_PROGRESS", startedAt: now } };
    }

    case "READY_TIMEOUT":
      if (state.status !== "READY_CHECK") return fail("WRONG_STATUS");
      if (now < state.readyDeadline) return fail("TOO_EARLY");
      return cancel("READY_TIMEOUT", now);

    case "DECLARE": {
      if (state.status !== "IN_PROGRESS") return fail("WRONG_STATUS");
      if (action.winnerId !== null && !isPlayer(action.winnerId)) return fail("INVALID_DECLARATION");
      const phaseDeadline = new Date(now.getTime() + timings.confirmation);
      return {
        ok: true,
        patch: {
          status: "AWAITING_CONFIRMATION",
          declaredById: action.userId,
          declaredWinnerId: action.winnerId,
          confirmedBy: [action.userId],
          phaseDeadline,
        },
        timer: { kind: "CONFIRMATION_TIMEOUT", at: phaseDeadline },
      };
    }

    case "CONFIRM": {
      if (state.status !== "AWAITING_CONFIRMATION") return fail("WRONG_STATUS");
      if (action.userId === state.declaredById) return fail("OWN_DECLARATION");
      if (state.confirmedBy.includes(action.userId)) return fail("ALREADY_READY");
      const confirmedBy = [...state.confirmedBy, action.userId];
      // Tous les joueurs ont confirmé : la partie est validée.
      if (state.seats.every((s) => confirmedBy.includes(s.userId))) return complete(state.declaredWinnerId, now, { confirmedBy });
      return { ok: true, patch: { confirmedBy } };
    }

    case "DISPUTE":
      if (state.status !== "AWAITING_CONFIRMATION") return fail("WRONG_STATUS");
      if (action.userId === state.declaredById) return fail("OWN_DECLARATION");
      return { ok: true, patch: { status: "DISPUTED", phaseDeadline: null } };

    case "CONFIRMATION_TIMEOUT":
      if (state.status !== "AWAITING_CONFIRMATION") return fail("WRONG_STATUS");
      if (state.phaseDeadline && now < state.phaseDeadline) return fail("TOO_EARLY");
      // Sans contestation dans le délai, la déclaration est validée (joueurs absents compris).
      return complete(state.declaredWinnerId, now);

    case "LAST_STANDING":
      if (state.status !== "IN_PROGRESS") return fail("WRONG_STATUS");
      if (!isPlayer(action.winnerId)) return fail("INVALID_DECLARATION");
      return complete(action.winnerId, now, { conceded: true });

    case "ADMIN_RESOLVE":
      if (state.status !== "DISPUTED") return fail("WRONG_STATUS");
      if (action.resolution === "CANCEL") return cancel("ADMIN", now);
      if (action.resolution.winnerId !== null && !isPlayer(action.resolution.winnerId)) return fail("INVALID_DECLARATION");
      return complete(action.resolution.winnerId, now);

    case "ADMIN_CANCEL":
      if (state.status === "COMPLETED" || state.status === "CANCELLED") return fail("WRONG_STATUS");
      return cancel("ADMIN", now);

    case "JUDGE_DECISION":
      if (state.status !== "IN_PROGRESS" && state.status !== "AWAITING_CONFIRMATION") return fail("WRONG_STATUS");
      if (action.winnerId !== null && !isPlayer(action.winnerId)) return fail("INVALID_DECLARATION");
      return complete(action.winnerId, now);
  }
}
