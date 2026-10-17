// Adversaire fictif pour tester seul en local : se connecte avec un compte existant, entre en file,
// se déclare prêt et confirme automatiquement les résultats déclarés contre lui.
//
//   npm run bot -w realtime -- <email> <mot de passe> [--dispute] [--unranked]

import type { AnyMatch, ClientToServerEvents, ServerToClientEvents } from "@ygo/shared";
import { io, type Socket } from "socket.io-client";

const [email, password, ...flags] = process.argv.slice(2);
if (!email || !password) {
  console.error("Usage : npm run bot -w realtime -- <email> <mot de passe> [--dispute] [--unranked]");
  process.exit(1);
}
const dispute = flags.includes("--dispute");
const mode = flags.includes("--unranked") ? "YGO_STANDARD:UNRANKED" : "YGO_STANDARD:RANKED";
const webUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
const realtimeUrl = process.env.NEXT_PUBLIC_REALTIME_URL ?? "http://localhost:4000";

const response = await fetch(`${webUrl}/api/auth/sign-in/email`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: webUrl },
  body: JSON.stringify({ email, password }),
});
if (!response.ok) {
  console.error("Connexion refusée :", response.status, await response.text());
  process.exit(1);
}
const cookie = response.headers
  .getSetCookie()
  .map((c) => c.split(";")[0])
  .join("; ");

const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(realtimeUrl, {
  extraHeaders: { cookie },
  transports: ["websocket"],
});
let me = "";
const handled = new Set<string>();

socket.on("connect", async () => {
  const session = await socket.emitWithAck("session:get");
  if (session.ok && session.data.activeMatchId) return joinMatch(session.data.activeMatchId);
  const joined = await socket.emitWithAck("queue:join", { mode });
  console.info(joined.ok ? "🤖 En file d'attente…" : `🤖 File refusée : ${joined.error}`);
});

socket.on("match:found", ({ matchId }) => joinMatch(matchId));
socket.on("match:state", (match) => react(match));
socket.on("connect_error", (error) => console.error("🤖 Connexion temps réel refusée :", error.message));

async function joinMatch(matchId: string) {
  const joined = await socket.emitWithAck("match:join", { matchId });
  if (!joined.ok) return console.error("🤖 Impossible de rejoindre :", joined.error);
  console.info(`🤖 Match ${matchId} rejoint`);
  await react(joined.data);
}

async function react(match: AnyMatch) {
  if (match.game !== "YUGIOH") return console.info("🤖 Le bot ne joue qu'au Yu-Gi-Oh!");
  const key = `${match.id}:${match.status}`;
  if (handled.has(key)) return;
  handled.add(key);
  console.info(`🤖 État : ${match.status}`);

  if (!me) {
    const session = await fetch(`${webUrl}/api/auth/get-session`, { headers: { cookie } }).then((r) => r.json());
    me = session.user.id;
  }

  if (match.status === "READY_CHECK" && !match.players.find((p) => p.id === me)?.ready) {
    await socket.emitWithAck("match:ready", { matchId: match.id });
  }
  if (match.status === "AWAITING_CONFIRMATION" && match.declaration?.byId !== me) {
    const event = dispute ? "match:dispute" : "match:confirm";
    console.info(`🤖 ${dispute ? "Conteste" : "Confirme"} la déclaration`);
    await socket.emitWithAck(event, { matchId: match.id });
  }
  if (match.status === "COMPLETED" || match.status === "CANCELLED") {
    console.info("🤖 Match terminé, au revoir.");
    socket.disconnect();
    process.exit(0);
  }
}
