"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "duel-arena:devices";

type StoredDevices = { videoId?: string; audioId?: string };

function readStored(): StoredDevices {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as StoredDevices;
  } catch {
    return {};
  }
}

function writeStored(value: StoredDevices) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // stockage indisponible (navigation privée…) : le choix ne sera simplement pas mémorisé
  }
}

export type MediaError = "PERMISSION_DENIED" | "NO_CAMERA" | "IN_USE" | "UNSUPPORTED" | "UNKNOWN";

export const MEDIA_ERROR_MESSAGES: Record<MediaError, string> = {
  PERMISSION_DENIED: "Accès à la caméra refusé. Autorisez-le dans les réglages du navigateur (icône à gauche de l'adresse).",
  NO_CAMERA: "Aucune caméra détectée.",
  IN_USE: "La caméra est déjà utilisée par une autre application.",
  UNSUPPORTED: "Votre navigateur ne permet pas l'accès à la caméra (une connexion HTTPS est nécessaire).",
  UNKNOWN: "Impossible d'accéder à la caméra.",
};

function toMediaError(error: unknown): MediaError {
  const name = (error as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "PERMISSION_DENIED";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "NO_CAMERA";
  if (name === "NotReadableError") return "IN_USE";
  return "UNKNOWN";
}

/**
 * Caméra (filmant le terrain) et micro du joueur.
 * Le choix des appareils est mémorisé ; couper le micro désactive la piste sans renégocier la connexion.
 */
export function useLocalMedia(enabled: boolean) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<MediaError | null>(null);
  const [hasMic, setHasMic] = useState(true);
  const [devices, setDevices] = useState<{ video: MediaDeviceInfo[]; audio: MediaDeviceInfo[] }>({ video: [], audio: [] });
  // localStorage n'existe pas côté serveur : null jusqu'à l'exécution dans le navigateur.
  const [selected, setSelected] = useState<StoredDevices | null>(() => (typeof window === "undefined" ? null : readStored()));
  const [micMuted, setMicMuted] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const micMutedRef = useRef(false);


  const refreshDevices = useCallback(async () => {
    const all = await navigator.mediaDevices.enumerateDevices();
    setDevices({
      video: all.filter((d) => d.kind === "videoinput" && d.deviceId),
      audio: all.filter((d) => d.kind === "audioinput" && d.deviceId),
    });
  }, []);

  const videoId = selected?.videoId;
  const audioId = selected?.audioId;
  const ready = selected !== null;

  useEffect(() => {
    if (!enabled || !ready) return;
    let cancelled = false;
    const video: MediaTrackConstraints = {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      ...(videoId && { deviceId: { exact: videoId } }),
    };
    const audio: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      ...(audioId && { deviceId: { exact: audioId } }),
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("UNSUPPORTED");
        return;
      }
      let next: MediaStream;
      try {
        next = await navigator.mediaDevices.getUserMedia({ video, audio });
        setHasMic(true);
      } catch (first) {
        // Appareil mémorisé débranché : on retente avec les appareils par défaut.
        try {
          next = await navigator.mediaDevices.getUserMedia({
            video: (first as Error)?.name === "OverconstrainedError" ? { width: { ideal: 1280 } } : video,
            audio: false,
          });
          setHasMic(false);
        } catch (second) {
          if (!cancelled) setError(toMediaError(second));
          return;
        }
      }
      if (cancelled) {
        next.getTracks().forEach((t) => t.stop());
        return;
      }
      next.getAudioTracks().forEach((t) => (t.enabled = !micMutedRef.current));
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = next;
      setStream(next);
      setError(null);
      await refreshDevices();
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, ready, videoId, audioId, refreshDevices]);

  // Libère la caméra quand elle n'est plus nécessaire (fin du match, départ de la page).
  useEffect(() => {
    if (enabled) return;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, [enabled]);
  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  useEffect(() => {
    navigator.mediaDevices?.addEventListener("devicechange", refreshDevices);
    return () => navigator.mediaDevices?.removeEventListener("devicechange", refreshDevices);
  }, [refreshDevices]);

  const selectDevice = useCallback((kind: "video" | "audio", deviceId: string) => {
    setSelected((current) => {
      const next = { ...current, [kind === "video" ? "videoId" : "audioId"]: deviceId };
      writeStored(next);
      return next;
    });
  }, []);

  const toggleMic = useCallback(() => {
    const muted = !micMutedRef.current;
    micMutedRef.current = muted;
    setMicMuted(muted);
    streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !muted));
  }, []);

  return {
    stream: enabled ? stream : null,
    error,
    hasMic,
    devices,
    selected: selected ?? {},
    selectDevice,
    micMuted,
    toggleMic,
  };
}

export type LocalMedia = ReturnType<typeof useLocalMedia>;

/** Niveau sonore (0–1) d'un flux, pour l'indicateur « parle ». */
export function useAudioLevel(stream: MediaStream | null) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!stream || stream.getAudioTracks().length === 0) return;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const id = setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      setLevel(peak / 128);
    }, 150);
    return () => {
      clearInterval(id);
      void context.close();
    };
  }, [stream]);
  return level;
}
