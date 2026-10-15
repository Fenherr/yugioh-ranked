"use client";

import type { ActionError, ClientToServerEvents, ServerToClientEvents } from "@ygo/shared";
import { useEffect, useState, useSyncExternalStore } from "react";
import { io, type Socket } from "socket.io-client";

export type RealtimeSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: RealtimeSocket | null = null;
let serverPlaceholder: RealtimeSocket | null = null;

/** Connexion unique au serveur temps réel, partagée par toute l'application. */
export function getSocket(): RealtimeSocket {
  // Rendu côté serveur : instance inerte (jamais connectée) ; la vraie connexion naît dans le navigateur.
  if (typeof window === "undefined") {
    serverPlaceholder ??= io("http://localhost", { autoConnect: false });
    return serverPlaceholder;
  }
  if (!socket) {
    // En production, le temps réel est servi sur la même origine que le site (proxy Caddy sur /socket.io).
    socket = io(process.env.NEXT_PUBLIC_REALTIME_URL || window.location.origin, {
      withCredentials: true, // envoie le cookie de session Better Auth
      transports: ["websocket"],
    });
  }
  return socket;
}

export function useSocket() {
  const s = getSocket();
  const connected = useSyncExternalStore(
    (onChange) => {
      s.on("connect", onChange);
      s.on("disconnect", onChange);
      return () => {
        s.off("connect", onChange);
        s.off("disconnect", onChange);
      };
    },
    () => s.connected,
    () => false,
  );
  return { socket: s, connected };
}

/** Abonnement typé à un événement serveur. */
export function useSocketEvent<E extends keyof ServerToClientEvents>(event: E, handler: ServerToClientEvents[E]) {
  const { socket } = useSocket();
  useEffect(() => {
    // Les signatures d'événements de Socket.IO ne se laissent pas inférer génériquement.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s = socket as any;
    s.on(event, handler);
    return () => {
      s.off(event, handler);
    };
  }, [socket, event, handler]);
}

/** Horloge locale corrigée du décalage avec le serveur, rafraîchie chaque seconde. */
export function useServerClock(serverOffsetMs: number) {
  const [now, setNow] = useState(() => Date.now() + serverOffsetMs);
  useEffect(() => {
    const tick = () => setNow(Date.now() + serverOffsetMs);
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [serverOffsetMs]);
  return now;
}

export function formatCountdown(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

const ERRORS: Record<ActionError, string> = {
  NOT_A_PLAYER: "Vous ne participez pas à ce match.",
  WRONG_STATUS: "Cette action n'est plus possible à ce stade du match.",
  ALREADY_READY: "Vous êtes déjà prêt.",
  TOO_EARLY: "Trop tôt pour cette action.",
  INVALID_DECLARATION: "Déclaration invalide.",
  OWN_DECLARATION: "Vous ne pouvez pas confirmer votre propre déclaration.",
  NOT_DECLARER_OPPONENT: "Seul l'adversaire peut répondre à cette déclaration.",
  NOT_FOUND: "Match introuvable.",
  CONFLICT: "Action simultanée détectée, réessayez.",
  UNAUTHORIZED: "Session expirée, reconnectez-vous.",
  IN_MATCH: "Vous avez déjà un match en cours.",
  QUEUE_COOLDOWN: "Trop de « Prêt » manqués : vous pourrez rejouer dans quelques minutes.",
  PROFILE_INCOMPLETE: "Confirmez votre email et choisissez un pseudo avant de jouer.",
  INVALID_LP: "Valeur de PV invalide.",
  NOTHING_TO_UNDO: "Rien à annuler.",
  MATCH_DECIDED: "Le Bo3 est déjà joué : déclarez le résultat.",
  EXTENSION_LIMIT: "Temps additionnel maximal atteint (15 minutes).",
  FORBIDDEN: "Action réservée au judge qui a pris l'appel.",
  CALL_ALREADY_OPEN: "Un appel est déjà en cours pour ce match.",
  MESSAGE_INVALID: "Message vide ou trop long.",
  SPECTATORS_FULL: "Ce match a déjà le nombre maximal de spectateurs.",
  SPECTATORS_DISABLED: "Les joueurs de ce match n'acceptent pas les spectateurs.",
  USER_NOT_FOUND: "Aucun joueur avec ce pseudo.",
  FRIEND_SELF: "Vous ne pouvez pas vous ajouter vous-même.",
  ALREADY_FRIENDS: "Vous êtes déjà amis.",
  REQUEST_PENDING: "Demande déjà envoyée, en attente de réponse.",
  NOT_FRIENDS: "Ce joueur ne fait pas (ou plus) partie de vos amis.",
  FRIENDS_LIMIT: "Nombre maximal d'amis atteint.",
  FRIEND_OFFLINE: "Votre ami n'est pas connecté.",
  FRIEND_BUSY: "Votre ami est déjà en match.",
  CHALLENGE_EXPIRED: "Ce défi a expiré.",
};

export function actionErrorMessage(error: ActionError) {
  return ERRORS[error] ?? "Une erreur est survenue.";
}
