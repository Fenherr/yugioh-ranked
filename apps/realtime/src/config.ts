import { MATCHMAKING, TIMINGS, type Timings } from "@ygo/shared";
import type { TurnConfig } from "./turn.ts";

export type RealtimeConfig = {
  port: number;
  /** Origine publique du site Next.js (CORS). */
  webUrl: string;
  /** Adresse à laquelle le serveur temps réel joint le site pour vérifier les sessions (réseau interne en production). */
  authUrl: string;
  redisUrl: string;
  /** Préfixe des clés Redis : permet d'isoler les tests. */
  redisPrefix: string;
  timings: Timings;
  matchmakingTickMs: number;
  turn: TurnConfig;
  /** Secret partagé avec le site pour l'API interne (actions d'administration). null = API désactivée. */
  internalSecret: string | null;
};

/**
 * Durées surchargées par MATCH_TIMINGS (ex. « readyCheck=8000,match=15000 »), pour les tests E2E uniquement.
 * Ignoré en production.
 */
function timingsFromEnv(): Timings {
  const timings: Timings = { ...TIMINGS };
  const raw = process.env.MATCH_TIMINGS;
  if (!raw || process.env.NODE_ENV === "production") return timings;
  for (const pair of raw.split(",")) {
    const [key, value] = pair.split("=").map((v) => v.trim());
    if (key in timings && Number(value) > 0) timings[key as keyof Timings] = Number(value);
  }
  return timings;
}

const list = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

export function loadConfig(): RealtimeConfig {
  return {
    port: Number(process.env.REALTIME_PORT ?? 4000),
    webUrl: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    authUrl: process.env.WEB_INTERNAL_URL || process.env.BETTER_AUTH_URL || "http://localhost:3000",
    redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
    redisPrefix: process.env.REDIS_PREFIX || "ygo",
    timings: timingsFromEnv(),
    matchmakingTickMs: MATCHMAKING.tickMs,
    turn: {
      stunUrls: list(process.env.STUN_URLS ?? "stun:stun.l.google.com:19302"),
      turnUrls: list(process.env.TURN_URLS),
      turnSecret: process.env.TURN_SECRET || null,
      ttlSeconds: 6 * 60 * 60,
    },
    internalSecret: process.env.INTERNAL_API_SECRET || null,
  };
}
