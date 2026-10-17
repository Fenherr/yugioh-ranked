// État « en jeu » d'un match : points de vie, manches gagnées et historique.
// Fonctions pures : le serveur les applique et diffuse le résultat.

import { GAMES_TO_WIN, STARTING_LP } from "./constants.ts";

export const MAX_LP = 999_999;
export const MAX_LP_DELTA = 100_000;
/** Nombre d'entrées d'historique conservées par manche. */
const HISTORY_LIMIT = 50;

export type Slot = 0 | 1;

export type LpEntry = {
  id: number;
  slot: Slot;
  game: number;
  before: number;
  after: number;
  at: string;
};

export type GameEntry = {
  game: number;
  loser: Slot;
  /** PV au moment où la manche a été concédée (pour pouvoir l'annuler). */
  lp: [number, number];
};

export type LiveState = {
  /** PV de départ du format (8 000 en Yu-Gi-Oh!, 20 en Magic) ; absent des anciens matchs : 8 000. */
  startingLp?: number;
  /** Manche en cours (1, 2 ou 3). */
  game: number;
  lp: [number, number];
  games: [number, number];
  history: LpEntry[];
  gameLog: GameEntry[];
  nextId: number;
};

export type LpOperation = { kind: "delta"; amount: number } | { kind: "set"; value: number } | { kind: "halve" };

export type LiveAction =
  /** Correction directe par un judge : PV et manches des deux joueurs. */
  | { type: "JUDGE_SET"; lp: [number, number]; games: [number, number] }
  | { type: "LP"; slot: Slot; op: LpOperation }
  | { type: "LP_UNDO"; slot: Slot }
  | { type: "GAME_LOST"; slot: Slot }
  | { type: "GAME_UNDO"; slot: Slot };

export type LiveError = "INVALID_LP" | "NOTHING_TO_UNDO" | "MATCH_DECIDED";

export function initialLiveState(startingLp: number = STARTING_LP): LiveState {
  return { startingLp, game: 1, lp: [startingLp, startingLp], games: [0, 0], history: [], gameLog: [], nextId: 1 };
}

/** PV de départ d'un état en jeu (8 000 pour les matchs antérieurs aux formats). */
export const startingLpOf = (state: LiveState) => state.startingLp ?? STARTING_LP;

/** Vainqueur du Bo3 selon le score saisi en jeu (null si personne n'a encore 2 manches). */
export function liveWinner(state: LiveState): Slot | null {
  if (state.games[0] >= GAMES_TO_WIN) return 0;
  if (state.games[1] >= GAMES_TO_WIN) return 1;
  return null;
}

function nextLp(current: number, op: LpOperation): number | null {
  let value: number;
  switch (op.kind) {
    case "delta":
      if (!Number.isInteger(op.amount) || op.amount === 0 || Math.abs(op.amount) > MAX_LP_DELTA) return null;
      value = current + op.amount;
      break;
    case "set":
      if (!Number.isInteger(op.value) || op.value < 0 || op.value > MAX_LP) return null;
      value = op.value;
      break;
    case "halve":
      value = Math.ceil(current / 2);
      break;
    default:
      return null;
  }
  return Math.min(MAX_LP, Math.max(0, value));
}

export function applyLive(
  state: LiveState,
  action: LiveAction,
  now: Date,
): { ok: true; state: LiveState } | { ok: false; error: LiveError } {
  const decided = liveWinner(state) !== null;

  switch (action.type) {
    case "JUDGE_SET": {
      const validLp = action.lp.every((v) => Number.isInteger(v) && v >= 0 && v <= MAX_LP);
      const validGames = action.games.every((g) => Number.isInteger(g) && g >= 0 && g <= GAMES_TO_WIN);
      if (!validLp || !validGames || (action.games[0] === GAMES_TO_WIN && action.games[1] === GAMES_TO_WIN)) {
        return { ok: false, error: "INVALID_LP" };
      }
      const decidedNow = action.games.some((g) => g >= GAMES_TO_WIN);
      const game = decidedNow ? Math.max(state.game, action.games[0] + action.games[1]) : action.games[0] + action.games[1] + 1;
      // Chaque PV modifié laisse une trace dans l'historique (visible des deux joueurs).
      let nextId = state.nextId;
      const entries: LpEntry[] = [];
      for (const slot of [0, 1] as const) {
        if (action.lp[slot] !== state.lp[slot]) {
          entries.push({ id: nextId++, slot, game, before: state.lp[slot], after: action.lp[slot], at: now.toISOString() });
        }
      }
      return {
        ok: true,
        state: {
          ...state,
          lp: [...action.lp],
          games: [...action.games],
          game,
          history: [...state.history, ...entries].slice(-HISTORY_LIMIT),
          nextId,
        },
      };
    }

    case "LP": {
      if (decided) return { ok: false, error: "MATCH_DECIDED" };
      const before = state.lp[action.slot];
      const after = nextLp(before, action.op);
      if (after === null) return { ok: false, error: "INVALID_LP" };
      if (after === before) return { ok: true, state };
      const lp: [number, number] = [...state.lp];
      lp[action.slot] = after;
      const entry: LpEntry = { id: state.nextId, slot: action.slot, game: state.game, before, after, at: now.toISOString() };
      return {
        ok: true,
        state: { ...state, lp, history: [...state.history, entry].slice(-HISTORY_LIMIT), nextId: state.nextId + 1 },
      };
    }

    case "LP_UNDO": {
      // Annule la dernière modification de ses propres PV dans la manche en cours.
      const index = state.history.findLastIndex((e) => e.slot === action.slot && e.game === state.game);
      if (index === -1) return { ok: false, error: "NOTHING_TO_UNDO" };
      const lp: [number, number] = [...state.lp];
      lp[action.slot] = state.history[index].before;
      return { ok: true, state: { ...state, lp, history: state.history.filter((_, i) => i !== index) } };
    }

    case "GAME_LOST": {
      if (decided) return { ok: false, error: "MATCH_DECIDED" };
      const winner: Slot = action.slot === 0 ? 1 : 0;
      const games: [number, number] = [...state.games];
      games[winner] += 1;
      const gameLog = [...state.gameLog, { game: state.game, loser: action.slot, lp: state.lp }];
      const matchOver = games[winner] >= GAMES_TO_WIN;
      return {
        ok: true,
        state: {
          ...state,
          games,
          gameLog,
          // Nouvelle manche aux PV de départ du format, sauf si le Bo3 est joué.
          game: matchOver ? state.game : state.game + 1,
          lp: matchOver ? state.lp : [startingLpOf(state), startingLpOf(state)],
        },
      };
    }

    case "GAME_UNDO": {
      // Seul le joueur qui a concédé la dernière manche peut l'annuler, et tant que la manche suivante n'a pas bougé.
      const last = state.gameLog.at(-1);
      if (!last || last.loser !== action.slot) return { ok: false, error: "NOTHING_TO_UNDO" };
      const nextGameStarted = state.history.some((e) => e.game > last.game);
      if (nextGameStarted) return { ok: false, error: "NOTHING_TO_UNDO" };
      const winner: Slot = last.loser === 0 ? 1 : 0;
      const games: [number, number] = [...state.games];
      games[winner] -= 1;
      return {
        ok: true,
        state: { ...state, games, game: last.game, lp: last.lp, gameLog: state.gameLog.slice(0, -1) },
      };
    }
  }
}
