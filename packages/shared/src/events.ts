// Contrat Socket.IO entre le navigateur et le serveur temps réel.

import type { CancelReason, MatchOutcome, MatchStatus, Score, TransitionError } from "./match-machine.ts";

export type PublicPlayer = {
  id: string;
  username: string;
  image: string | null;
  rating: number;
  ready: boolean;
};

export type RatingDelta = { userId: string; before: number; after: number };

/** État d'un match tel que vu par les joueurs (dates en ISO). */
export type PublicMatch = {
  id: string;
  status: MatchStatus;
  players: [PublicPlayer, PublicPlayer];
  readyDeadline: string;
  startedAt: string | null;
  endsAt: string | null;
  phaseDeadline: string | null;
  timeExpired: boolean;
  conceded: boolean;
  declaration: {
    byId: string;
    outcome: MatchOutcome;
    score: Score | null;
    diceWinnerId: string | null;
  } | null;
  outcome: MatchOutcome | null;
  cancelReason: CancelReason | null;
  ratingChanges: RatingDelta[];
  /** Heure du serveur, pour corriger le décalage d'horloge des chronos côté client. */
  serverNow: string;
};

export type QueueStatus =
  | { inQueue: false }
  | { inQueue: true; since: string; window: number };

export type ActionError =
  | TransitionError
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNAUTHORIZED"
  | "IN_MATCH"
  | "QUEUE_COOLDOWN"
  | "PROFILE_INCOMPLETE";

export type Ack<T = void> = (response: { ok: true; data: T } | { ok: false; error: ActionError; until?: string }) => void;

export type DeclarePayload =
  | { matchId: string; claim: "WIN"; score: Score; diceWinnerId: string }
  | { matchId: string; claim: "NO_WINNER"; diceWinnerId: string };

export interface ServerToClientEvents {
  "queue:status": (status: QueueStatus) => void;
  "match:found": (payload: { matchId: string }) => void;
  "match:state": (match: PublicMatch) => void;
  /** Envoyé à la connexion si le joueur a un match en cours. */
  "session:active-match": (payload: { matchId: string } | null) => void;
}

export type SessionSnapshot = { queue: QueueStatus; activeMatchId: string | null };

export interface ClientToServerEvents {
  /** État courant du joueur (file d'attente, match actif) : utile quand un composant se monte après la connexion. */
  "session:get": (ack: Ack<SessionSnapshot>) => void;
  "queue:join": (ack: Ack<QueueStatus>) => void;
  "queue:leave": (ack: Ack<QueueStatus>) => void;
  "match:join": (payload: { matchId: string }, ack: Ack<PublicMatch>) => void;
  "match:ready": (payload: { matchId: string }, ack: Ack) => void;
  "match:finish": (payload: { matchId: string }, ack: Ack) => void;
  "match:declare": (payload: DeclarePayload, ack: Ack) => void;
  "match:confirm": (payload: { matchId: string }, ack: Ack) => void;
  "match:dispute": (payload: { matchId: string }, ack: Ack) => void;
  "match:concede": (payload: { matchId: string }, ack: Ack) => void;
}
