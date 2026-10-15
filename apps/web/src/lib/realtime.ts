"use client";

import type { ActionError, ClientToServerEvents, ServerToClientEvents } from "@ygo/shared";
import { useEffect, useState, useSyncExternalStore } from "react";
import { io, type Socket } from "socket.io-client";
import { translator } from "@/i18n/client";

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

/** Message traduit d'une erreur du serveur temps réel (dans un gestionnaire d'événement). */
export function actionErrorMessage(error: ActionError) {
  return translator()(`errors.${error}`);
}
