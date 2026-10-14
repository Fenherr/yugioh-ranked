import { MATCHMAKING, TIMINGS, type Timings } from "@ygo/shared";
import type { TurnConfig } from "./turn.ts";

export type RealtimeConfig = {
  port: number;
  /** Origine du site Next.js (CORS + vérification des sessions). */
  webUrl: string;
  redisUrl: string;
  /** Préfixe des clés Redis : permet d'isoler les tests. */
  redisPrefix: string;
  timings: Timings;
  matchmakingTickMs: number;
  turn: TurnConfig;
};

const list = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

export function loadConfig(): RealtimeConfig {
  return {
    port: Number(process.env.REALTIME_PORT ?? 4000),
    webUrl: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
    redisPrefix: "ygo",
    timings: { ...TIMINGS },
    matchmakingTickMs: MATCHMAKING.tickMs,
    turn: {
      stunUrls: list(process.env.STUN_URLS ?? "stun:stun.l.google.com:19302"),
      turnUrls: list(process.env.TURN_URLS),
      turnSecret: process.env.TURN_SECRET || null,
      ttlSeconds: 6 * 60 * 60,
    },
  };
}
