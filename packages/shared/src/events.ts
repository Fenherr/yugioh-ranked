// Contrat Socket.IO entre le navigateur et le serveur temps réel.

import type { CommanderCommand, CommanderLive, CommanderLiveError } from "./commander-live.ts";
import type { DuelFormatId, FormatId } from "./formats.ts";
import { DUEL_FORMATS } from "./formats.ts";
import type { CommanderPlayerCount, GameKind } from "./games.ts";
import type { LiveError, LiveState, LpOperation } from "./live.ts";
import type { CancelReason, MatchOutcome, MatchStatus, Score, TransitionError } from "./match-machine.ts";

export type PublicPlayer = {
  id: string;
  username: string;
  image: string | null;
  rating: number;
  ready: boolean;
};

export type RatingDelta = { userId: string; before: number; after: number };

/** État d'un duel Yu-Gi-Oh! tel que vu par les joueurs (dates en ISO). */
export type PublicMatch = {
  /** Jeu et format (Yu-Gi-Oh! Standard / Genesys / Edison, Magic Standard / Pauper) : Bo3 en 50 minutes. */
  game: GameKind;
  format: DuelFormatId;
  id: string;
  status: MatchStatus;
  /** false : match non classé, sans effet sur les cotes. */
  ranked: boolean;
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
  /** PV, manches et historique (index 0 = players[0]). */
  live: LiveState;
  /** Appel à un judge en cours (null si aucun). */
  judgeCall: { id: string; status: "OPEN" | "TAKEN"; judgeId: string | null; judgeName: string | null } | null;
  /** Temps additionnel accordé par les judges (ms). */
  extensionMs: number;
  /** Heure du serveur, pour corriger le décalage d'horloge des chronos côté client. */
  serverNow: string;
};

/** État d'une partie de Commander (Magic) à 2, 3 ou 4 joueurs : une seule partie, sans chrono, jamais classée. */
export type CommanderMatch = {
  game: "MAGIC";
  format: "MTG_COMMANDER";
  id: string;
  status: MatchStatus;
  ranked: false;
  playerCount: CommanderPlayerCount;
  /** Joueurs dans l'ordre des sièges (index = siège dans `live.seats`). */
  players: PublicPlayer[];
  readyDeadline: string;
  startedAt: string | null;
  phaseDeadline: string | null;
  /** Déclaration en attente : vainqueur annoncé (null = partie nulle) et joueurs l'ayant confirmée. */
  declaration: { byId: string; winnerId: string | null; confirmedBy: string[] } | null;
  /** Vainqueur (null avec le statut COMPLETED = partie nulle). */
  winnerId: string | null;
  /** Partie gagnée parce que tous les autres joueurs ont abandonné. */
  conceded: boolean;
  cancelReason: CancelReason | null;
  live: CommanderLive;
  judgeCall: PublicMatch["judgeCall"];
  serverNow: string;
};

/** Match de n'importe quel format (diffusé dans la salle) ; à distinguer par `format`. */
export type AnyMatch = PublicMatch | CommanderMatch;

/**
 * Files d'attente : pour chaque format 1 contre 1, une file classée (cote du format en jeu) et une non classée ;
 * pour Commander, une file par nombre de joueurs.
 */
export type QueueMode = `${DuelFormatId}:RANKED` | `${DuelFormatId}:UNRANKED` | `MTG_COMMANDER:${CommanderPlayerCount}`;
export const QUEUE_MODES: readonly QueueMode[] = [
  ...DUEL_FORMATS.flatMap((f) => [`${f}:RANKED` as const, `${f}:UNRANKED` as const]),
  "MTG_COMMANDER:2",
  "MTG_COMMANDER:3",
  "MTG_COMMANDER:4",
];

/** Format, classement et nombre de joueurs (Commander) d'une file d'attente. */
export function parseQueueMode(mode: QueueMode): { format: FormatId; ranked: boolean; players: CommanderPlayerCount | null } {
  const [format, option] = mode.split(":") as [FormatId, string];
  if (format === "MTG_COMMANDER") return { format, ranked: false, players: Number(option) as CommanderPlayerCount };
  return { format, ranked: option === "RANKED", players: null };
}

/** Nombre de joueurs d'une file Commander (null pour les files 1 contre 1). */
export function commanderQueueSize(mode: QueueMode): CommanderPlayerCount | null {
  return parseQueueMode(mode).players;
}

export type QueueStatus =
  | { inQueue: false }
  /** `window` : écart de cote accepté (Yu-Gi-Oh!) ; `waiting` : joueurs dans la file (Commander). */
  | { inQueue: true; mode: QueueMode; since: string; window: number; waiting: number };

export type ActionError =
  | TransitionError
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNAUTHORIZED"
  | "IN_MATCH"
  | "QUEUE_COOLDOWN"
  | "PROFILE_INCOMPLETE"
  | "FORBIDDEN"
  | "CALL_ALREADY_OPEN"
  | "MESSAGE_INVALID"
  | "SPECTATORS_FULL"
  | "SPECTATORS_DISABLED"
  | "USER_NOT_FOUND"
  | "FRIEND_SELF"
  | "ALREADY_FRIENDS"
  | "REQUEST_PENDING"
  | "NOT_FRIENDS"
  | "FRIENDS_LIMIT"
  | "FRIEND_OFFLINE"
  | "FRIEND_BUSY"
  | "CHALLENGE_EXPIRED"
  | LiveError
  | CommanderLiveError;

export type UserRole = "user" | "judge" | "admin";

/** Rôle dans la salle d'un match : joueur, judge (arbitre) ou spectateur. */
export type RoomRole = "player" | "judge" | "spectator";

/** Match en direct, tel qu'affiché dans la liste des matchs à regarder. */
export type LiveMatchSummary = {
  id: string;
  game: GameKind;
  format: FormatId;
  status: MatchStatus;
  ranked: boolean;
  /** Joueurs dans l'ordre des sièges (2 en Yu-Gi-Oh!, 2 à 4 en Commander). */
  players: { username: string; rating: number }[];
  /** Commander : points de vie de chaque joueur (null en Yu-Gi-Oh!). */
  lives: number[] | null;
  /** Cote moyenne des deux joueurs (arrondie). */
  averageRating: number;
  games: [number, number];
  startedAt: string | null;
  /** Fin du chrono de 50 min (temps additionnel compris), null avant le début du duel. */
  endsAt: string | null;
  spectators: number;
  full: boolean;
};

/** Message du chat d'un match. `author` null = message système (appel, prise en charge…). */
export type ChatMessage = {
  id: string;
  matchId: string;
  author: { id: string; name: string; role: "player" | "judge" } | null;
  body: string;
  createdAt: string;
};

export const CHAT_MAX_LENGTH = 500;

/** Message du chat des spectateurs : réservé aux spectateurs, jamais montré aux joueurs ni enregistré en base. */
export type SpectatorChatMessage = {
  id: string;
  matchId: string;
  author: { id: string; name: string };
  body: string;
  createdAt: string;
};

// ─── Amis ─────────────────────────────────────────────────────────────

/** En ligne (vert), en match (orange), hors ligne (gris). */
export type FriendPresence = "ONLINE" | "IN_MATCH" | "OFFLINE";

export type Friend = {
  id: string;
  username: string;
  image: string | null;
  presence: FriendPresence;
  /** Match en cours de l'ami (si présence IN_MATCH). */
  matchId: string | null;
  /** Peut-on regarder son match ? (null s'il n'est pas en match) */
  spectate: "OK" | "SPECTATORS_DISABLED" | "SPECTATORS_FULL" | null;
  /** Messages privés non lus reçus de cet ami. */
  unread: number;
};

export type FriendRequest = {
  id: string;
  username: string;
  image: string | null;
  /** « incoming » : à accepter ou refuser ; « outgoing » : envoyée, en attente. */
  direction: "incoming" | "outgoing";
};

export type FriendsSnapshot = { friends: Friend[]; requests: FriendRequest[] };

export type DirectMessage = { id: string; fromId: string; toId: string; body: string; createdAt: string };

/** Défi en duel non classé envoyé à un ami (valable quelques dizaines de secondes). */
/** `format` : format du duel proposé, toujours non classé (Commander : partie à 2 joueurs). */
export type Challenge = { fromId: string; fromName: string; toId: string; expiresAt: string; format: FormatId };

/** Appel visible dans le tableau des judges. */
export type JudgeCallSummary = {
  id: string;
  matchId: string;
  status: "OPEN" | "TAKEN";
  createdAt: string;
  openedBy: string;
  game: GameKind;
  format: FormatId;
  /** Pseudos des joueurs, dans l'ordre des sièges (2 à 4). */
  players: string[];
  judge: { id: string; name: string } | null;
};

/** Action d'un joueur sur l'état en jeu : toujours sur ses propres PV / manches. */
export type LiveCommand =
  | { type: "LP"; op: LpOperation }
  | { type: "LP_UNDO" }
  | { type: "GAME_LOST" }
  | { type: "GAME_UNDO" };

// Types minimaux de la signalisation WebRTC (le serveur ne fait que relayer, sans dépendre du DOM).
export type RtcDescription = { type: "offer" | "answer" | "pranswer" | "rollback"; sdp?: string };
export type RtcCandidate = {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
};
export type RtcSignal =
  // `session` (vidéo vers un judge / spectateur) : identifie la connexion, pour ignorer les signaux d'une ancienne session.
  | { kind: "description"; description: RtcDescription; session?: string }
  | { kind: "candidate"; candidate: RtcCandidate | null; session?: string }
  /** État des médias de l'émetteur, affiché chez l'adversaire. */
  | { kind: "media"; micMuted: boolean; cameraOn: boolean }
  /** Demande à l'autre pair de repartir d'une connexion neuve (échec durable). */
  | { kind: "restart" }
  /** « Ma connexion est prête » : déclenche (ou renvoie) l'offre du pair initiateur. */
  | { kind: "hello"; reply: boolean };

export type IceServer = { urls: string | string[]; username?: string; credential?: string };

export type Ack<T = void> = (response: { ok: true; data: T } | { ok: false; error: ActionError; until?: string }) => void;

export type DeclarePayload =
  | { matchId: string; claim: "WIN"; score: Score; diceWinnerId: string }
  | { matchId: string; claim: "NO_WINNER"; diceWinnerId: string };

export interface ServerToClientEvents {
  "queue:status": (status: QueueStatus) => void;
  "match:found": (payload: { matchId: string }) => void;
  "match:state": (match: AnyMatch) => void;
  /** Envoyé à la connexion si le joueur a un match en cours. */
  "session:active-match": (payload: { matchId: string } | null) => void;
  /** Présence dans la salle du match (joueur ou judge spectateur). */
  "rtc:peer": (payload: { matchId: string; userId: string; present: boolean; role: RoomRole }) => void;
  /** `channel` : « duel » entre les deux joueurs, « spectate » entre un joueur et un judge. `to` : destinataire. */
  "rtc:signal": (payload: { matchId: string; from: string; signal: RtcSignal; channel?: "duel" | "spectate"; to?: string }) => void;
  "chat:message": (message: ChatMessage) => void;
  /** Chat des spectateurs (reçu uniquement par les spectateurs du match). */
  "watch:chat-message": (message: SpectatorChatMessage) => void;
  /** Nombre de spectateurs présents dans la salle. */
  "match:spectators": (payload: { matchId: string; count: number }) => void;
  /** Liste des appels ouverts / pris en charge, envoyée aux judges abonnés. */
  "judge:calls": (calls: JudgeCallSummary[]) => void;
  /** Liste d'amis ou demandes modifiées (ou présence d'un ami changée) : à redemander. */
  "friends:changed": () => void;
  "dm:message": (message: DirectMessage) => void;
  "challenge:received": (challenge: Challenge) => void;
  /** Défi clos : accepté (avec le match créé), refusé, annulé par l'auteur. */
  "challenge:closed": (payload: { fromId: string; toId: string; reason: "ACCEPTED" | "DECLINED" | "CANCELLED"; matchId?: string }) => void;
}

export type SessionSnapshot = { queue: QueueStatus; activeMatchId: string | null };

export interface ClientToServerEvents {
  /** État courant du joueur (file d'attente, match actif) : utile quand un composant se monte après la connexion. */
  "session:get": (ack: Ack<SessionSnapshot>) => void;
  "queue:join": (payload: { mode: QueueMode }, ack: Ack<QueueStatus>) => void;
  "queue:leave": (ack: Ack<QueueStatus>) => void;
  "match:join": (payload: { matchId: string }, ack: Ack<AnyMatch>) => void;
  /** Quitte la salle d'un match (spectateur ou judge qui change de page). */
  "match:leave": (payload: { matchId: string }) => void;
  "match:ready": (payload: { matchId: string }, ack: Ack) => void;
  "match:finish": (payload: { matchId: string }, ack: Ack) => void;
  "match:declare": (payload: DeclarePayload, ack: Ack) => void;
  "match:confirm": (payload: { matchId: string }, ack: Ack) => void;
  "match:dispute": (payload: { matchId: string }, ack: Ack) => void;
  "match:concede": (payload: { matchId: string }, ack: Ack) => void;
  "live:action": (payload: { matchId: string; command: LiveCommand }, ack: Ack) => void;
  /** Commander : ses propres compteurs (PV, poison, dégâts de commandant reçus, abandon). */
  "commander:action": (payload: { matchId: string; command: CommanderCommand }, ack: Ack) => void;
  /** Commander : annonce du vainqueur (`winnerId`) ou d'une partie nulle (`null`), à confirmer par les autres. */
  "commander:declare": (payload: { matchId: string; winnerId: string | null }, ack: Ack) => void;
  /** Serveurs STUN/TURN (identifiants TURN temporaires). */
  "rtc:ice-servers": (ack: Ack<IceServer[]>) => void;
  "rtc:signal": (payload: { matchId: string; signal: RtcSignal; channel?: "duel" | "spectate"; to?: string }) => void;
  "chat:history": (payload: { matchId: string }, ack: Ack<ChatMessage[]>) => void;
  /** Matchs en direct qu'il est possible de regarder. */
  "watch:list": (ack: Ack<LiveMatchSummary[]>) => void;
  "chat:send": (payload: { matchId: string; body: string }, ack: Ack) => void;
  /** Chat des spectateurs : réservé aux spectateurs présents dans la salle du match. */
  "watch:chat-history": (payload: { matchId: string }, ack: Ack<SpectatorChatMessage[]>) => void;
  "watch:chat-send": (payload: { matchId: string; body: string }, ack: Ack) => void;
  /** Un joueur appelle un judge. */
  "judge:call": (payload: { matchId: string }, ack: Ack) => void;
  // Actions réservées aux judges et admins
  "judge:subscribe": (ack: Ack<JudgeCallSummary[]>) => void;
  "judge:take": (payload: { callId: string }, ack: Ack<{ matchId: string }>) => void;
  "judge:close": (payload: { callId: string }, ack: Ack) => void;
  "judge:extend": (payload: { matchId: string; minutes: number }, ack: Ack) => void;
  "judge:set-live": (payload: { matchId: string; lp: [number, number]; games: [number, number] }, ack: Ack) => void;
  "judge:game-loss": (payload: { matchId: string; slot: 0 | 1 }, ack: Ack) => void;
  "judge:decide": (payload: { matchId: string; outcome: MatchOutcome }, ack: Ack) => void;
  /** Commander : correction des compteurs d'un joueur par le judge. */
  "judge:commander-set": (payload: { matchId: string; seat: number; life: number; poison: number; commanderDamage: number[] }, ack: Ack) => void;
  /** Commander : décision du judge (vainqueur, ou partie nulle avec `null`). */
  "judge:commander-decide": (payload: { matchId: string; winnerId: string | null }, ack: Ack) => void;
  // Amis, messages privés et défis
  "friends:list": (ack: Ack<FriendsSnapshot>) => void;
  "friends:request": (payload: { username: string }, ack: Ack) => void;
  "friends:respond": (payload: { userId: string; accept: boolean }, ack: Ack) => void;
  "friends:remove": (payload: { userId: string }, ack: Ack) => void;
  /** Conversation avec un ami (les messages reçus sont marqués lus). */
  "dm:history": (payload: { userId: string }, ack: Ack<DirectMessage[]>) => void;
  "dm:send": (payload: { userId: string; body: string }, ack: Ack<DirectMessage>) => void;
  "dm:read": (payload: { userId: string }) => void;
  "challenge:send": (payload: { userId: string; format?: FormatId }, ack: Ack<Challenge>) => void;
  "challenge:cancel": (payload: { userId: string }) => void;
  "challenge:respond": (payload: { userId: string; accept: boolean }, ack: Ack<{ matchId: string | null }>) => void;
}
