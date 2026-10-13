import { MATCHMAKING, TIMINGS, type Timings } from "@ygo/shared";

export type RealtimeConfig = {
  port: number;
  /** Origine du site Next.js (CORS + vérification des sessions). */
  webUrl: string;
  redisUrl: string;
  /** Préfixe des clés Redis : permet d'isoler les tests. */
  redisPrefix: string;
  timings: Timings;
  matchmakingTickMs: number;
};

export function loadConfig(): RealtimeConfig {
  return {
    port: Number(process.env.REALTIME_PORT ?? 4000),
    webUrl: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
    redisPrefix: "ygo",
    timings: { ...TIMINGS },
    matchmakingTickMs: MATCHMAKING.tickMs,
  };
}
