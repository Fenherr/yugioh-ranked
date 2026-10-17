"use client";

import type { IceServer, RoomRole, RtcSignal } from "@ygo/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeSocket } from "./realtime";

export type PeerStatus = "waiting" | "connecting" | "connected" | "reconnecting";
export type RemoteMediaState = { micMuted: boolean; cameraOn: boolean };

type Options = {
  socket: RealtimeSocket;
  connected: boolean;
  matchId: string;
  opponentId: string;
  /** Le pair « poli » cède en cas d'offres simultanées (pattern « perfect negotiation »). */
  polite: boolean;
  localStream: MediaStream | null;
  micMuted: boolean;
  enabled: boolean;
  /** Débit vidéo maximal envoyé à cet adversaire (parties à 3-4 joueurs : la connexion montante est partagée). */
  maxBitrate?: number;
};

const FAILED_RESET_MS = 5_000;

/** Ligne « o= » d'une description SDP : identifie la session et sa version (identique pour une offre renvoyée). */
const sdpOrigin = (sdp: string | undefined) => sdp?.match(/^o=.*$/m)?.[0] ?? null;

/**
 * Connexion vidéo/audio pair-à-pair avec l'adversaire. La signalisation passe par Socket.IO ;
 * la connexion est recréée quand l'adversaire (re)joint la salle ou qu'elle échoue durablement.
 */
export function usePeerConnection({
  socket,
  connected,
  matchId,
  opponentId,
  polite,
  localStream,
  micMuted,
  enabled,
  maxBitrate,
}: Options) {
  const [iceServers, setIceServers] = useState<IceServer[] | null>(null);
  // Présence par joueur : l'annonce peut arriver avant que l'on connaisse l'adversaire (avant l'état du match).
  const [presence, setPresence] = useState<Record<string, boolean>>({});
  const presenceRef = useRef<Record<string, boolean>>({});
  const opponentPresent = opponentId !== "" && presence[opponentId] === true;
  const [generation, setGeneration] = useState(0);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState>("new");
  const [remoteMedia, setRemoteMedia] = useState<RemoteMediaState>({ micMuted: false, cameraOn: true });
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const handleSignalRef = useRef<(signal: RtcSignal) => void>(() => {});
  const micMutedRef = useRef(micMuted);
  const localStreamRef = useRef(localStream);

  // Signaux adressés à l'adversaire : à 3-4 joueurs, chaque paire de joueurs a sa propre connexion.
  const send = useCallback(
    (signal: RtcSignal) => socket.emit("rtc:signal", { matchId, signal, to: opponentId }),
    [socket, matchId, opponentId],
  );

  // Serveurs STUN/TURN, redemandés à chaque reconnexion au serveur (les identifiants TURN expirent).
  useEffect(() => {
    if (!connected || !enabled) return;
    socket.emit("rtc:ice-servers", (response) => setIceServers(response.ok ? response.data : []));
  }, [socket, connected, enabled]);

  // Présence de l'adversaire : son arrivée (ou retour) déclenche une connexion neuve.
  useEffect(() => {
    const onPeer = (payload: { matchId: string; userId: string; present: boolean; role: RoomRole }) => {
      // Judges et spectateurs n'ont pas de connexion « duel » : leur arrivée ne doit pas la recréer.
      if (payload.matchId !== matchId || payload.role !== "player") return;
      const wasPresent = presenceRef.current[payload.userId] === true;
      presenceRef.current = { ...presenceRef.current, [payload.userId]: payload.present };
      setPresence(presenceRef.current);
      // Une annonce en double (arrivées simultanées) ne doit pas recréer une connexion en cours de négociation.
      if (payload.present && !wasPresent) setGeneration((g) => g + 1);
    };
    const onSignal = (payload: { matchId: string; from: string; signal: RtcSignal; channel?: "duel" | "spectate" }) => {
      if (payload.channel === "spectate") return; // vidéo vers / depuis un judge : gérée par lib/spectate
      if (payload.matchId === matchId && payload.from === opponentId) handleSignalRef.current(payload.signal);
    };
    // Hors ligne, on ne sait plus si l'adversaire est là : le serveur le redira au retour dans la salle.
    const onDisconnect = () => {
      presenceRef.current = {};
      setPresence({});
    };
    socket.on("rtc:peer", onPeer);
    socket.on("rtc:signal", onSignal);
    socket.on("disconnect", onDisconnect);
    return () => {
      socket.off("rtc:peer", onPeer);
      socket.off("rtc:signal", onSignal);
      socket.off("disconnect", onDisconnect);
    };
  }, [socket, matchId, opponentId]);

  // Déclaré avant l'effet de création : les effets s'exécutent dans l'ordre, la référence est donc à jour.
  // Changement de caméra / micro en cours de partie : on remplace les pistes sans renégocier.
  useEffect(() => {
    localStreamRef.current = localStream;
    const pc = pcRef.current;
    if (!pc || !localStream) return;
    for (const track of localStream.getTracks()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === track.kind);
      if (sender) void sender.replaceTrack(track);
      // Nouveau type de piste (micro branché en cours de partie) : ajout, ce qui déclenche une renégociation.
      else if (!polite || pc.remoteDescription) pc.addTrack(track, localStream);
    }
  }, [localStream, polite]);

  // Création de la connexion (une par « génération »).
  const hasLocalStream = localStream !== null;
  const active = enabled && iceServers !== null && opponentPresent && hasLocalStream;
  useEffect(() => {
    if (!active || !iceServers) return;
    const pc = new RTCPeerConnection({ iceServers });
    pcRef.current = pc;
    let makingOffer = false;
    let ignoreOffer = false;
    let failedTimer: ReturnType<typeof setTimeout> | undefined;

    // Ajoute les pistes locales absentes de la connexion (une par type).
    const addLocalTracks = () => {
      const stream = localStreamRef.current;
      if (!stream) return;
      for (const track of stream.getTracks()) {
        if (!pc.getSenders().some((sender) => sender.track?.kind === track.kind)) pc.addTrack(track, stream);
      }
    };
    // L'initiateur ajoute ses pistes tout de suite (son offre les décrit). L'autre pair attend l'offre :
    // ses pistes réutilisent alors les transceivers de l'offre et passent dans la réponse, sans renégociation.
    if (!polite) addLocalTracks();

    pc.ontrack = ({ track, streams }) => {
      setRemoteStream((current) => {
        if (streams[0]) return streams[0];
        const next = current ?? new MediaStream();
        next.addTrack(track);
        return next;
      });
    };
    pc.onicecandidate = ({ candidate }) => send({ kind: "candidate", candidate: candidate?.toJSON() ?? null });
    const sendOffer = async () => {
      try {
        makingOffer = true;
        if (pc.signalingState === "have-local-offer" && pc.localDescription) {
          // Offre déjà envoyée mais peut-être perdue (pair pas encore prêt) : on la renvoie,
          // avec les candidats ICE collectés entre-temps.
          send({ kind: "description", description: pc.localDescription.toJSON() });
          return;
        }
        if (pc.signalingState !== "stable") return;
        await pc.setLocalDescription();
        send({ kind: "description", description: pc.localDescription!.toJSON() });
      } catch (error) {
        console.warn("Négociation WebRTC", error);
      } finally {
        makingOffer = false;
      }
    };
    // Le pair initiateur (non poli) fait l'offre initiale ; l'autre attend. Une fois la session établie,
    // les deux peuvent renégocier (ajout d'un micro…), les collisions étant gérées par la politesse.
    pc.onnegotiationneeded = () => {
      if (polite && !pc.remoteDescription) return;
      void sendOffer();
    };
    pc.onconnectionstatechange = () => {
      clearTimeout(failedTimer);
      setConnectionState(pc.connectionState);
      switch (pc.connectionState) {
        case "connected":
          send({ kind: "media", micMuted: micMutedRef.current, cameraOn: true });
          if (maxBitrate) void limitVideoBitrate(pc, maxBitrate);
          break;
        case "disconnected":
          pc.restartIce();
          break;
        case "failed":
          pc.restartIce();
          // Toujours en échec après quelques secondes : on repart d'une connexion neuve des deux côtés.
          failedTimer = setTimeout(() => {
            send({ kind: "restart" });
            setGeneration((g) => g + 1);
          }, FAILED_RESET_MS);
          break;
      }
    };

    // Les signaux sont traités un par un, dans l'ordre d'arrivée (une offre doit être appliquée
    // entièrement avant de traiter la suivante ou les candidats qui la suivent).
    let queue: Promise<void> = Promise.resolve();
    const process = async (signal: RtcSignal) => {
      try {
        if (signal.kind === "description") {
          // Offre déjà traitée, renvoyée par l'initiateur qui ne savait pas si elle était arrivée.
          if (
            signal.description.type === "offer" &&
            pc.remoteDescription &&
            sdpOrigin(signal.description.sdp) === sdpOrigin(pc.remoteDescription.sdp)
          ) {
            return;
          }
          const offerCollision = signal.description.type === "offer" && (makingOffer || pc.signalingState !== "stable");
          ignoreOffer = !polite && offerCollision;
          if (ignoreOffer) return;
          await pc.setRemoteDescription(signal.description);
          if (signal.description.type === "offer") {
            addLocalTracks();
            await pc.setLocalDescription();
            send({ kind: "description", description: pc.localDescription!.toJSON() });
          }
        } else if (signal.kind === "candidate") {
          // Candidat d'une offre qui nous a manqué : l'offre renvoyée les contiendra.
          if (!pc.remoteDescription) return;
          try {
            await pc.addIceCandidate(signal.candidate ?? undefined);
          } catch (error) {
            if (!ignoreOffer) throw error;
          }
        } else if (signal.kind === "media") {
          setRemoteMedia({ micMuted: signal.micMuted, cameraOn: signal.cameraOn });
        } else if (signal.kind === "restart") {
          setGeneration((g) => g + 1);
        } else if (signal.kind === "hello") {
          if (!signal.reply && pc.remoteDescription) {
            // L'adversaire est reparti d'une connexion neuve alors que la nôtre appartient à l'ancienne session.
            setGeneration((g) => g + 1);
          } else if (polite) {
            if (!signal.reply) send({ kind: "hello", reply: true });
          } else if (!pc.remoteDescription) {
            await sendOffer();
          }
        }
      } catch (error) {
        console.warn("Signal WebRTC ignoré", error);
      }
    };
    handleSignalRef.current = (signal) => {
      queue = queue.then(() => process(signal));
    };

    // Annonce que cette connexion est prête à recevoir une offre.
    send({ kind: "hello", reply: false });

    return () => {
      clearTimeout(failedTimer);
      handleSignalRef.current = () => {};
      pc.close();
      pcRef.current = null;
      setRemoteStream(null);
      setConnectionState("new");
    };
  }, [active, iceServers, generation, polite, send, maxBitrate]);

  const status: PeerStatus = !active
    ? "waiting"
    : connectionState === "connected"
      ? "connected"
      : connectionState === "disconnected" || connectionState === "failed"
        ? "reconnecting"
        : "connecting";

  // Prévient l'adversaire quand on coupe / rétablit son micro.
  useEffect(() => {
    micMutedRef.current = micMuted;
    if (status === "connected") send({ kind: "media", micMuted, cameraOn: true });
  }, [micMuted, status, send]);

  return { remoteStream, status, opponentPresent, remoteMedia };
}

/** Plafonne le débit de la vidéo envoyée sur cette connexion (sans renégociation). */
async function limitVideoBitrate(pc: RTCPeerConnection, maxBitrate: number) {
  for (const sender of pc.getSenders()) {
    if (sender.track?.kind !== "video") continue;
    const parameters = sender.getParameters();
    if (!parameters.encodings?.length) parameters.encodings = [{}];
    parameters.encodings[0].maxBitrate = maxBitrate;
    try {
      await sender.setParameters(parameters);
    } catch (error) {
      console.warn("Débit vidéo non modifiable", error);
    }
  }
}
