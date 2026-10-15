"use client";

import { useEffect, useRef } from "react";

/** Voix des judges présents dans la salle, jouée chez le joueur (élément audio invisible). */
export function JudgeVoices({ streams }: { streams: MediaStream[] }) {
  return streams.map((stream) => <JudgeVoice key={stream.id} stream={stream} />);
}

function JudgeVoice({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    audio.srcObject = stream;
    // Le joueur a déjà interagi avec la page (« Je suis prêt ») : la lecture automatique est autorisée.
    void audio.play().catch(() => {});
  }, [stream]);
  return <audio ref={ref} data-judge-voice autoPlay hidden />;
}
