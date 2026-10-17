// État « en jeu » d'une partie de Commander : points de vie, poison et dégâts de commandant de chaque siège.
// Fonctions pures : le serveur les applique et diffuse le résultat.

import { commanderRules } from "./games.ts";

/** Bornes de saisie (les points de vie peuvent devenir négatifs en Magic). */
export const COMMANDER_LIFE_MIN = -999;
export const COMMANDER_LIFE_MAX = 9_999;
export const COMMANDER_COUNTER_MAX = 999;
export const COMMANDER_DELTA_MAX = 1_000;
const HISTORY_LIMIT = 200;

export type CommanderCounter = "LIFE" | "POISON" | "COMMANDER";

export type CommanderSeat = {
  life: number;
  poison: number;
  /** Blessures de combat reçues de chaque commandant adverse (index = siège de l'adversaire). */
  commanderDamage: number[];
  /** Le joueur a abandonné la partie. */
  conceded: boolean;
};

export type CommanderEntry = {
  id: number;
  seat: number;
  counter: CommanderCounter;
  /** Pour les dégâts de commandant : siège du commandant qui les a infligés. */
  from?: number;
  before: number;
  after: number;
  at: string;
};

export type CommanderLive = {
  seats: CommanderSeat[];
  history: CommanderEntry[];
  /** Sièges éliminés, dans l'ordre d'élimination (pour le classement de la partie). */
  eliminated: number[];
  nextId: number;
};

/** Commande d'un joueur : toujours sur ses propres compteurs. */
export type CommanderCommand =
  | { type: "LIFE"; amount: number }
  | { type: "POISON"; amount: number }
  | { type: "COMMANDER"; from: number; amount: number }
  | { type: "UNDO" }
  | { type: "CONCEDE" };

export type CommanderLiveAction =
  | ({ seat: number } & CommanderCommand)
  /** Correction directe par un judge des compteurs d'un siège. */
  | { type: "JUDGE_SET"; seat: number; life: number; poison: number; commanderDamage: number[] };

export type CommanderLiveError = "INVALID_LP" | "NOTHING_TO_UNDO" | "PLAYER_ELIMINATED";

export function initialCommanderLive(playerCount: number): CommanderLive {
  const { startingLife } = commanderRules(playerCount);
  return {
    seats: Array.from({ length: playerCount }, () => ({
      life: startingLife,
      poison: 0,
      commanderDamage: Array.from({ length: playerCount }, () => 0),
      conceded: false,
    })),
    history: [],
    eliminated: [],
    nextId: 1,
  };
}

/** Un joueur a perdu : abandon, 0 PV ou moins, 10 poisons, ou 21 blessures d'un même commandant. */
export function isEliminated(live: CommanderLive, seat: number) {
  const s = live.seats[seat];
  const rules = commanderRules(live.seats.length);
  return (
    s.conceded ||
    s.life <= 0 ||
    s.poison >= rules.poisonLimit ||
    s.commanderDamage.some((damage) => damage >= rules.commanderDamageLimit)
  );
}

/** Sièges encore en jeu. */
export function aliveSeats(live: CommanderLive) {
  return live.seats.map((_, seat) => seat).filter((seat) => !isEliminated(live, seat));
}

/** Seul survivant (proposé comme vainqueur), ou null tant que plusieurs joueurs sont en jeu. */
export function commanderSurvivor(live: CommanderLive): number | null {
  const alive = aliveSeats(live);
  return alive.length === 1 ? alive[0] : null;
}

const validDelta = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n !== 0 && Math.abs(n) <= COMMANDER_DELTA_MAX;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Met à jour l'ordre d'élimination : ajoute les nouveaux éliminés, retire ceux revenus en jeu (correction). */
function withEliminations(live: CommanderLive): CommanderLive {
  const stillOut = live.eliminated.filter((seat) => isEliminated(live, seat));
  const newlyOut = live.seats.map((_, seat) => seat).filter((seat) => isEliminated(live, seat) && !stillOut.includes(seat));
  return { ...live, eliminated: [...stillOut, ...newlyOut] };
}

function record(live: CommanderLive, entry: Omit<CommanderEntry, "id" | "at">, now: Date): CommanderLive {
  const history = [...live.history, { ...entry, id: live.nextId, at: now.toISOString() }].slice(-HISTORY_LIMIT);
  return { ...live, history, nextId: live.nextId + 1 };
}

export function applyCommanderLive(
  live: CommanderLive,
  action: CommanderLiveAction,
  now: Date,
): { ok: true; live: CommanderLive } | { ok: false; error: CommanderLiveError } {
  const count = live.seats.length;
  if (!Number.isInteger(action.seat) || action.seat < 0 || action.seat >= count) return { ok: false, error: "INVALID_LP" };
  const seat = live.seats[action.seat];
  const replaceSeat = (next: CommanderSeat) => live.seats.map((s, i) => (i === action.seat ? next : s));

  switch (action.type) {
    case "LIFE":
    case "POISON": {
      if (!validDelta(action.amount)) return { ok: false, error: "INVALID_LP" };
      if (seat.conceded) return { ok: false, error: "PLAYER_ELIMINATED" };
      const counter = action.type;
      const before = counter === "LIFE" ? seat.life : seat.poison;
      const after =
        counter === "LIFE"
          ? clamp(before + action.amount, COMMANDER_LIFE_MIN, COMMANDER_LIFE_MAX)
          : clamp(before + action.amount, 0, COMMANDER_COUNTER_MAX);
      if (after === before) return { ok: false, error: "INVALID_LP" };
      const next = counter === "LIFE" ? { ...seat, life: after } : { ...seat, poison: after };
      const updated = record({ ...live, seats: replaceSeat(next) }, { seat: action.seat, counter, before, after }, now);
      return { ok: true, live: withEliminations(updated) };
    }

    case "COMMANDER": {
      const from = action.from;
      if (!Number.isInteger(from) || from < 0 || from >= count || from === action.seat) return { ok: false, error: "INVALID_LP" };
      if (!validDelta(action.amount)) return { ok: false, error: "INVALID_LP" };
      if (seat.conceded) return { ok: false, error: "PLAYER_ELIMINATED" };
      const before = seat.commanderDamage[from];
      const after = clamp(before + action.amount, 0, COMMANDER_COUNTER_MAX);
      if (after === before) return { ok: false, error: "INVALID_LP" };
      // Les blessures de combat d'un commandant sont aussi des pertes de points de vie.
      const lifeAfter = clamp(seat.life - (after - before), COMMANDER_LIFE_MIN, COMMANDER_LIFE_MAX);
      const commanderDamage = seat.commanderDamage.map((d, i) => (i === from ? after : d));
      let updated = record(
        { ...live, seats: replaceSeat({ ...seat, life: lifeAfter, commanderDamage }) },
        { seat: action.seat, counter: "COMMANDER", from, before, after },
        now,
      );
      updated = record(updated, { seat: action.seat, counter: "LIFE", before: seat.life, after: lifeAfter }, now);
      return { ok: true, live: withEliminations(updated) };
    }

    case "UNDO": {
      if (seat.conceded) return { ok: false, error: "PLAYER_ELIMINATED" };
      const index = live.history.findLastIndex((e) => e.seat === action.seat);
      if (index === -1) return { ok: false, error: "NOTHING_TO_UNDO" };
      // Des dégâts de commandant ont enregistré deux lignes (dégâts puis PV) : on annule les deux.
      const last = live.history[index];
      const previous = live.history[index - 1];
      const undone =
        last.counter === "LIFE" && previous?.seat === action.seat && previous.counter === "COMMANDER" && previous.id === last.id - 1
          ? [previous, last]
          : [last];
      let next = { ...seat, commanderDamage: [...seat.commanderDamage] };
      for (const entry of undone) {
        if (entry.counter === "LIFE") next = { ...next, life: entry.before };
        else if (entry.counter === "POISON") next = { ...next, poison: entry.before };
        else next.commanderDamage[entry.from!] = entry.before;
      }
      const ids = new Set(undone.map((e) => e.id));
      return {
        ok: true,
        live: withEliminations({ ...live, seats: replaceSeat(next), history: live.history.filter((e) => !ids.has(e.id)) }),
      };
    }

    case "CONCEDE":
      if (seat.conceded) return { ok: false, error: "PLAYER_ELIMINATED" };
      return { ok: true, live: withEliminations({ ...live, seats: replaceSeat({ ...seat, conceded: true }) }) };

    case "JUDGE_SET": {
      const ints = [action.life, action.poison, ...(action.commanderDamage ?? [])];
      if (!Array.isArray(action.commanderDamage) || action.commanderDamage.length !== count) return { ok: false, error: "INVALID_LP" };
      if (!ints.every((n) => typeof n === "number" && Number.isInteger(n))) return { ok: false, error: "INVALID_LP" };
      const next: CommanderSeat = {
        ...seat,
        life: clamp(action.life, COMMANDER_LIFE_MIN, COMMANDER_LIFE_MAX),
        poison: clamp(action.poison, 0, COMMANDER_COUNTER_MAX),
        commanderDamage: action.commanderDamage.map((d, i) => (i === action.seat ? 0 : clamp(d, 0, COMMANDER_COUNTER_MAX))),
      };
      return { ok: true, live: withEliminations({ ...live, seats: replaceSeat(next) }) };
    }
  }
}
