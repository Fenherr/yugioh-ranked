// Appariement de la file d'attente : fonction pure, appelée à chaque tick du matchmaking.

import { MATCHMAKING } from "./constants.ts";

export type QueueEntry = {
  userId: string;
  rating: number;
  joinedAt: number;
  /** Dernier adversaire affronté : évité si une autre option existe. */
  lastOpponentId?: string | null;
};

/** Écart de cote accepté après `waitedMs` d'attente. */
export function ratingWindow(waitedMs: number) {
  const steps = Math.floor(waitedMs / MATCHMAKING.windowStepEveryMs);
  return Math.min(MATCHMAKING.baseWindow + steps * MATCHMAKING.windowStep, MATCHMAKING.maxWindow);
}

/**
 * Forme des paires en servant d'abord ceux qui attendent depuis le plus longtemps.
 * Deux joueurs sont compatibles si leur écart de cote tient dans la plus large des deux fenêtres.
 */
export function findPairs(entries: QueueEntry[], now: number): [QueueEntry, QueueEntry][] {
  const waiting = [...entries].sort((a, b) => a.joinedAt - b.joinedAt);
  const taken = new Set<string>();
  const pairs: [QueueEntry, QueueEntry][] = [];

  for (const player of waiting) {
    if (taken.has(player.userId)) continue;

    let best: QueueEntry | null = null;
    let bestScore = Infinity;
    for (const other of waiting) {
      if (other.userId === player.userId || taken.has(other.userId)) continue;
      const gap = Math.abs(player.rating - other.rating);
      const window = Math.max(ratingWindow(now - player.joinedAt), ratingWindow(now - other.joinedAt));
      if (gap > window) continue;
      const rematch = player.lastOpponentId === other.userId || other.lastOpponentId === player.userId;
      // Un rematch n'est choisi qu'en dernier recours.
      const score = gap + (rematch ? 10_000 : 0);
      if (score < bestScore) {
        best = other;
        bestScore = score;
      }
    }

    if (best) {
      taken.add(player.userId);
      taken.add(best.userId);
      pairs.push([player, best]);
    }
  }
  return pairs;
}
