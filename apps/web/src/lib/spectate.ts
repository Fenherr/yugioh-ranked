"use client";

import { type IceServer, type RoomRole, type RtcSignal, SPECTATOR_MAX_BITRATE } from "@ygo/shared";
import { useEffect, useRef, useState } from "react";
import type { RealtimeSocket } from "./realtime";

// Vidéo des joueurs vers les judges et les spectateurs. Schéma simple et sans collision : le joueur fait
// toujours l'offre, le judge ne fait que répondre (sa connexion naît à la réception de l'offre).
// Avec un judge, l'audio est bidirectionnel : le judge peut répondre avec son micro, sans renégociation
// (il attache sa piste au transceiver audio de l'offre, puis la remplace ou la coupe à volonté).

type PeerPayload = { matchId: string; userId: string; present: boolean; role: RoomRole };
type Viewer = { session: number; role: "judge" | "spectator" };
type SignalPayload = { matchId: string; from: string; signal: RtcSignal; channel?: "duel" | "spectate"; to?: string };

/** Serveurs ICE, demandés une fois connecté ; la promesse permet d'attendre s'ils ne sont pas encore là. */
function useIceServers(socket: RealtimeSocket, connected: boolean, enabled: boolean) {
  const [deferred] = useState(() => {
    let resolve!: (servers: IceServer[]) => void;
    const promise = new Promise<IceServer[]>((r) => (resolve = r));
    return { promise, resolve };
  });
  useEffect(() => {
    if (!connected || !enabled) return;
    socket.emit("rtc:ice-servers", (response) => deferred.resolve(response.ok ? response.data : []));
  }, [socket, connected, enabled, deferred]);
  return deferred.promise;
}

/**
 * Côté joueur : envoie sa caméra et son micro à chaque judge (pleine qualité) et à chaque spectateur
 * (qualité réduite, pour ménager la connexion du joueur) présent dans la salle.
 */
export function useSpectatorUplink({
  socket,
  connected,
  matchId,
  localStream,
  enabled,
}: {
  socket: RealtimeSocket;
  connected: boolean;
  matchId: string;
  localStream: MediaStream | null;
  enabled: boolean;
}) {
  // viewerId → session (incrémentée à chaque arrivée pour repartir d'une connexion neuve) et rôle
  const [viewers, setViewers] = useState<Record<string, Viewer>>({});
  // Voix de chaque judge (jamais celle d'un spectateur, qui n'envoie rien).
  const [judgeVoices, setJudgeVoices] = useState<Record<string, MediaStream>>({});
  const iceServers = useIceServers(socket, connected, enabled);
  // `tag` : identifiant de la connexion, joint à chaque signal ; le spectateur le renvoie dans ses réponses.
  const peers = useRef(new Map<string, { pc: RTCPeerConnection; session: number; tag: string }>());
  const presentRef = useRef(new Set<string>());
  const streamRef = useRef(localStream);

  useEffect(() => {
    const onPeer = (p: PeerPayload) => {
      if (p.matchId !== matchId || p.role === "player") return;
      const role = p.role;
      // Une annonce de présence en double ne doit pas recréer une connexion en cours de négociation.
      const wasPresent = presentRef.current.has(p.userId);
      if (p.present) presentRef.current.add(p.userId);
      else presentRef.current.delete(p.userId);
      if (p.present === wasPresent) return;
      setViewers((current) => {
        const next = { ...current };
        if (p.present) next[p.userId] = { session: (current[p.userId]?.session ?? 0) + 1, role };
        else delete next[p.userId];
        return next;
      });
    };
    const onSignal = ({ matchId: id, from, signal, channel }: SignalPayload) => {
      if (id !== matchId || channel !== "spectate") return;
      const peer = peers.current.get(from);
      // Signal d'une ancienne connexion (le spectateur répond à une offre périmée) : ignoré.
      if (!peer || !("session" in signal) || signal.session !== peer.tag) return;
      if (signal.kind === "description" && signal.description.type === "answer") {
        peer.pc.setRemoteDescription(signal.description).catch((e) => console.warn("Réponse du judge ignorée", e));
      } else if (signal.kind === "candidate" && peer.pc.remoteDescription) {
        peer.pc.addIceCandidate(signal.candidate ?? undefined).catch(() => {});
      }
    };
    const onDisconnect = () => {
      presentRef.current.clear();
      setViewers({});
    };
    socket.on("rtc:peer", onPeer);
    socket.on("rtc:signal", onSignal);
    socket.on("disconnect", onDisconnect);
    return () => {
      socket.off("rtc:peer", onPeer);
      socket.off("rtc:signal", onSignal);
      socket.off("disconnect", onDisconnect);
    };
  }, [socket, matchId]);

  // Création / fermeture des connexions selon les judges et spectateurs présents.
  useEffect(() => {
    streamRef.current = localStream;
    const active = enabled && localStream ? viewers : {};
    for (const [viewerId, peer] of peers.current) {
      if (active[viewerId]?.session !== peer.session) {
        peer.pc.close();
        peers.current.delete(viewerId);
        setJudgeVoices((voices) => {
          if (!(viewerId in voices)) return voices;
          const next = { ...voices };
          delete next[viewerId];
          return next;
        });
      }
    }
    for (const [viewerId, { session, role }] of Object.entries(active)) {
      if (peers.current.has(viewerId)) continue;
      void iceServers.then(async (servers) => {
        if (viewers[viewerId]?.session !== session || peers.current.has(viewerId) || !streamRef.current) return;
        const pc = new RTCPeerConnection({ iceServers: servers });
        const tag = crypto.randomUUID();
        peers.current.set(viewerId, { pc, session, tag });
        const send = (signal: RtcSignal) =>
          socket.emit("rtc:signal", { matchId, signal: { ...signal, session: tag } as RtcSignal, channel: "spectate", to: viewerId });
        const stream = streamRef.current;
        for (const track of stream.getTracks()) {
          // Spectateurs : vidéo allégée (débit plafonné, résolution réduite) ; judges : pleine qualité.
          const lighter = role === "spectator" && track.kind === "video";
          pc.addTransceiver(track, {
            direction: role === "judge" && track.kind === "audio" ? "sendrecv" : "sendonly",
            streams: [stream],
            ...(lighter && { sendEncodings: [{ maxBitrate: SPECTATOR_MAX_BITRATE, scaleResolutionDownBy: 1.5 }] }),
          });
        }
        if (role === "judge") {
          // Joueur sans micro : il doit tout de même pouvoir entendre le judge.
          if (stream.getAudioTracks().length === 0) pc.addTransceiver("audio", { direction: "recvonly" });
          pc.ontrack = ({ track }) => {
            if (track.kind === "audio") setJudgeVoices((voices) => ({ ...voices, [viewerId]: new MediaStream([track]) }));
          };
        }
        pc.onicecandidate = ({ candidate }) => send({ kind: "candidate", candidate: candidate?.toJSON() ?? null });
        await pc.setLocalDescription();
        send({ kind: "description", description: pc.localDescription!.toJSON() });
      });
    }
  }, [viewers, enabled, localStream, iceServers, socket, matchId]);

  // Changement de caméra / micro : remplacement des pistes envoyées aux judges.
  useEffect(() => {
    if (!localStream) return;
    for (const { pc } of peers.current.values()) {
      for (const track of localStream.getTracks()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === track.kind);
        if (sender) void sender.replaceTrack(track);
      }
    }
  }, [localStream]);

  useEffect(() => {
    const current = peers.current;
    return () => {
      for (const { pc } of current.values()) pc.close();
      current.clear();
    };
  }, []);

  const all = Object.values(viewers);
  return {
    watchingJudges: all.filter((v) => v.role === "judge").length,
    spectators: all.filter((v) => v.role === "spectator").length,
    judgeVoices: Object.values(judgeVoices),
  };
}

/** Transceiver audio d'une connexion (celui qui porte la voix du joueur et, en retour, celle du judge). */
const audioTransceiver = (pc: RTCPeerConnection) => pc.getTransceivers().find((t) => t.receiver.track.kind === "audio");

/**
 * Côté judge : reçoit la vidéo de chaque joueur (une connexion par joueur, créée à réception de son offre)
 * et lui envoie son micro (`micTrack`, null tant qu'il n'est pas activé).
 */
export function useSpectatorFeeds({
  socket,
  connected,
  matchId,
  enabled,
  micTrack = null,
}: {
  socket: RealtimeSocket;
  connected: boolean;
  matchId: string;
  enabled: boolean;
  micTrack?: MediaStreamTrack | null;
}) {
  const micRef = useRef(micTrack);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const iceServers = useIceServers(socket, connected, enabled);
  const peers = useRef(new Map<string, RTCPeerConnection>());
  // Session de la connexion en cours avec chaque joueur (renvoyée dans les réponses et les candidats).
  const sessions = useRef(new Map<string, string>());
  // Traitement des signaux d'un même joueur dans l'ordre d'arrivée.
  const queues = useRef(new Map<string, Promise<void>>());

  useEffect(() => {
    if (!enabled) return;
    const current = peers.current;
    const drop = (playerId: string) => {
      current.get(playerId)?.close();
      current.delete(playerId);
      setStreams((all) => {
        const next = { ...all };
        delete next[playerId];
        return next;
      });
    };

    const process = async (from: string, signal: RtcSignal) => {
      const session = "session" in signal ? signal.session : undefined;
      if (signal.kind === "description" && signal.description.type === "offer") {
        // Chaque offre d'un joueur ouvre une nouvelle session (il a recréé sa connexion).
        drop(from);
        const pc = new RTCPeerConnection({ iceServers: await iceServers });
        current.set(from, pc);
        if (session) sessions.current.set(from, session);
        const send = (s: RtcSignal) =>
          socket.emit("rtc:signal", { matchId, signal: { ...s, session } as RtcSignal, channel: "spectate", to: from });
        pc.onicecandidate = ({ candidate }) => send({ kind: "candidate", candidate: candidate?.toJSON() ?? null });
        pc.ontrack = ({ streams: [stream], track }) =>
          setStreams((all) => ({ ...all, [from]: stream ?? new MediaStream([track]) }));
        await pc.setRemoteDescription(signal.description);
        // Canal de retour pour la voix du judge, ouvert d'emblée : le micro s'y branche plus tard sans renégocier.
        const audio = audioTransceiver(pc);
        if (audio) {
          audio.direction = "sendrecv";
          await audio.sender.replaceTrack(micRef.current);
        }
        await pc.setLocalDescription();
        send({ kind: "description", description: pc.localDescription!.toJSON() });
      } else if (signal.kind === "candidate") {
        // Candidat d'une session précédente : ignoré.
        if (session !== sessions.current.get(from)) return;
        const pc = current.get(from);
        if (pc?.remoteDescription) await pc.addIceCandidate(signal.candidate ?? undefined);
      }
    };

    const onSignal = ({ matchId: id, from, signal, channel }: SignalPayload) => {
      if (id !== matchId || channel !== "spectate") return;
      const next = (queues.current.get(from) ?? Promise.resolve())
        .then(() => process(from, signal))
        .catch((e) => console.warn("Signal spectateur ignoré", e));
      queues.current.set(from, next);
    };
    const onPeer = (p: PeerPayload) => {
      if (p.matchId === matchId && p.role === "player" && !p.present) drop(p.userId);
    };
    socket.on("rtc:signal", onSignal);
    socket.on("rtc:peer", onPeer);
    return () => {
      socket.off("rtc:signal", onSignal);
      socket.off("rtc:peer", onPeer);
      for (const pc of current.values()) pc.close();
      current.clear();
    };
  }, [socket, matchId, enabled, iceServers]);

  // Micro activé, changé ou retiré : remplacé sur toutes les connexions en cours.
  useEffect(() => {
    micRef.current = micTrack;
    for (const pc of peers.current.values()) {
      const audio = audioTransceiver(pc);
      if (audio?.direction === "sendrecv") void audio.sender.replaceTrack(micTrack).catch(() => {});
    }
  }, [micTrack]);

  return streams;
}
