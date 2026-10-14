import { createHmac } from "node:crypto";
import type { IceServer } from "@ygo/shared";

export type TurnConfig = {
  stunUrls: string[];
  /** URLs du serveur TURN (coturn), ex. "turn:turn.example.com:3478". Vide = pas de relais. */
  turnUrls: string[];
  /** Secret partagé avec coturn (`static-auth-secret`). */
  turnSecret: string | null;
  ttlSeconds: number;
};

/**
 * Serveurs ICE pour un joueur. Les identifiants TURN sont temporaires (mécanisme « TURN REST API » de coturn) :
 * username = expiration:userId, mot de passe = HMAC-SHA1(secret, username).
 */
export function iceServersFor(userId: string, config: TurnConfig, now = Date.now()): IceServer[] {
  const servers: IceServer[] = config.stunUrls.length ? [{ urls: config.stunUrls }] : [];
  if (config.turnUrls.length && config.turnSecret) {
    const username = `${Math.floor(now / 1000) + config.ttlSeconds}:${userId}`;
    const credential = createHmac("sha1", config.turnSecret).update(username).digest("base64");
    servers.push({ urls: config.turnUrls, username, credential });
  }
  return servers;
}
