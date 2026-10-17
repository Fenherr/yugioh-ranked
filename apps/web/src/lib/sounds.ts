"use client";

import { useSyncExternalStore } from "react";

/**
 * Sons de notification, synthétisés avec Web Audio (aucun fichier à charger) :
 * message privé, défi reçu, match trouvé. Désactivables dans les Réglages (préférence de l'appareil).
 */
export type SoundKind = "message" | "challenge" | "match" | "judge";

// Notes (fréquence en Hz, début et durée en secondes) de chaque son.
const MELODIES: Record<SoundKind, { frequency: number; at: number; duration: number }[]> = {
  // Deux notes douces et brèves.
  message: [
    { frequency: 880, at: 0, duration: 0.12 },
    { frequency: 1318.5, at: 0.09, duration: 0.18 },
  ],
  // Arpège montant, répété : plus insistant (le défi expire au bout d'une minute).
  challenge: [
    { frequency: 659.3, at: 0, duration: 0.12 },
    { frequency: 830.6, at: 0.12, duration: 0.12 },
    { frequency: 987.8, at: 0.24, duration: 0.2 },
    { frequency: 659.3, at: 0.6, duration: 0.12 },
    { frequency: 830.6, at: 0.72, duration: 0.12 },
    { frequency: 987.8, at: 0.84, duration: 0.25 },
  ],
  // Appel à un judge (judges seulement) : deux notes graves répétées, distinctes des autres sons.
  judge: [
    { frequency: 392, at: 0, duration: 0.18 },
    { frequency: 523.3, at: 0.2, duration: 0.25 },
    { frequency: 392, at: 0.55, duration: 0.18 },
    { frequency: 523.3, at: 0.75, duration: 0.3 },
  ],
  // Petite fanfare : le match commence, il faut se préparer.
  match: [
    { frequency: 523.3, at: 0, duration: 0.14 },
    { frequency: 659.3, at: 0.14, duration: 0.14 },
    { frequency: 784, at: 0.28, duration: 0.14 },
    { frequency: 1046.5, at: 0.42, duration: 0.45 },
  ],
};

const STORAGE_KEY = "sounds";
const listeners = new Set<() => void>();
let context: AudioContext | null = null;

function readEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundsEnabled(enabled: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // Stockage indisponible (navigation privée) : la préférence vaut pour la session seulement.
  }
  listeners.forEach((listener) => listener());
}

export function useSoundsEnabled() {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    readEnabled,
    () => true,
  );
}

/** Joue un son de notification (sans effet si les sons sont coupés ou si le navigateur bloque l'audio). */
export function playSound(kind: SoundKind, { force = false } = {}) {
  if (!force && !readEnabled()) return;
  try {
    context ??= new AudioContext();
    // Sans interaction préalable avec la page, le navigateur garde le contexte suspendu : le son est perdu.
    if (context.state === "suspended") void context.resume();
    const start = context.currentTime + 0.02;
    const master = context.createGain();
    master.gain.value = 0.18;
    master.connect(context.destination);
    for (const note of MELODIES[kind]) {
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.value = note.frequency;
      const at = start + note.at;
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(1, at + 0.01);
      envelope.gain.exponentialRampToValueAtTime(0.001, at + note.duration);
      oscillator.connect(envelope).connect(master);
      oscillator.start(at);
      oscillator.stop(at + note.duration + 0.05);
    }
  } catch {
    // Web Audio indisponible : pas de son.
  }
}
