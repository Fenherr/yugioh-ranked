// Durées officielles d'un match (en millisecondes).
export const TIMINGS = {
  /** Temps de préparation : délai pour que les deux joueurs cliquent « Prêt ». */
  readyCheck: 5 * 60_000,
  /** Durée du match (Bo3). */
  match: 50 * 60_000,
  /** Délai de saisie du résultat une fois le match terminé ou le temps écoulé. */
  resultEntry: 5 * 60_000,
  /** Délai laissé à l'adversaire pour confirmer ou contester une déclaration. */
  confirmation: 5 * 60_000,
} as const;

export type Timings = { -readonly [K in keyof typeof TIMINGS]: number };

export const STARTING_LP = 8000;

/** Mode spectateur (pair-à-pair) : nombre maximal de spectateurs par match et débit vidéo envoyé à chacun. */
export const MAX_SPECTATORS = 5;
export const SPECTATOR_MAX_BITRATE = 500_000;

/** Chat des spectateurs : messages conservés (éphémères) par match et durée de conservation. */
export const SPECTATOR_CHAT_HISTORY = 100;
export const SPECTATOR_CHAT_TTL_MS = 24 * 60 * 60_000;

/** Temps additionnel qu'un judge peut accorder (en minutes), et plafond cumulé par match. */
export const JUDGE_EXTENSIONS_MIN = [1, 3, 5] as const;
export const JUDGE_EXTENSION_MAX_MS = 15 * 60_000;
export const GAMES_TO_WIN = 2;

/** Anti-abus : ready checks ratés tolérés sur une heure glissante, et durée du blocage de file. */
export const READY_FAILS_LIMIT = 3;
export const READY_FAILS_WINDOW_MS = 60 * 60_000;
export const QUEUE_COOLDOWN_MS = 5 * 60_000;

/** Matchmaking : écart de cote accepté, qui s'élargit avec l'attente. */
export const MATCHMAKING = {
  tickMs: 2_000,
  baseWindow: 100,
  windowStep: 50,
  windowStepEveryMs: 10_000,
  maxWindow: 500,
} as const;

/** Amis : nombre maximal (amis + demandes) et durée de validité d'un défi. */
export const MAX_FRIENDS = 100;
export const CHALLENGE_TTL_MS = 60_000;
