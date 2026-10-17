// Données de démonstration : joueurs fictifs (@demo.test) et historique de matchs simulé (Glicko-2 réel).
//
//   npm run seed:demo -w realtime            crée 30 joueurs et ~400 matchs
//   npm run seed:demo -w realtime -- --reset supprime les données de démonstration
//
// Les joueurs de démo n'ont pas de mot de passe : ils servent seulement à peupler classement et profils.

import { randomUUID } from "node:crypto";
import { prisma } from "@ygo/db";
import { DEFAULT_RATING, type Rating, rateMatch } from "@ygo/shared";

const DEMO_DOMAIN = "demo.test";
const PLAYER_COUNT = 30;
const MATCH_COUNT = 400;
const NAMES = [
  "Kaiba_Fan", "DarkMagician", "BlueEyes99", "Exodia.Hunter", "SynchroKing", "XyzQueen", "PendulumPro", "LinkMaster",
  "TrapCardTom", "MirrorForce", "PotOfGreed", "RaigekiRay", "SwordsOfLight", "Monster_Reborn", "SolemnJudge",
  "HarpieLady", "RedEyesRex", "JinzoJin", "Kuriboh_Lover", "Gemini.Gabi", "ToonWorld", "Ritual_Rita", "FusionFred",
  "ChainBurn", "TimeWizard", "GraveKeeper", "SpellCaster", "SkyStriker", "Branded_Ben", "Tearlament",
];

async function reset() {
  const users = await prisma.user.findMany({ where: { email: { endsWith: `@${DEMO_DOMAIN}` } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const { count } = await prisma.match.deleteMany({ where: { OR: [{ player1Id: { in: ids } }, { player2Id: { in: ids } }] } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  console.info(`🧹 ${ids.length} joueurs et ${count} matchs de démonstration supprimés.`);
}

async function seed() {
  await reset();

  // Chaque joueur a un « vrai niveau » caché qui détermine ses chances de victoire.
  const players = NAMES.slice(0, PLAYER_COUNT).map((name, i) => ({
    id: randomUUID(),
    name,
    skill: 1200 + Math.round(Math.random() * 1000),
    rating: { ...DEFAULT_RATING } as Rating,
    wins: 0,
    losses: 0,
    played: 0,
    lastMatchAt: null as Date | null,
    createdAt: new Date(Date.now() - (120 - i) * 24 * 3600_000),
  }));

  await prisma.user.createMany({
    data: players.map((p) => ({
      id: p.id,
      name: p.name,
      email: `${p.name.toLowerCase()}@${DEMO_DOMAIN}`,
      emailVerified: true,
      username: p.name.toLowerCase(),
      displayUsername: p.name,
      createdAt: p.createdAt,
    })),
  });

  const start = Date.now() - 90 * 24 * 3600_000;
  for (let i = 0; i < MATCH_COUNT; i++) {
    const at = new Date(start + (i / MATCH_COUNT) * 90 * 24 * 3600_000);
    // Appariement réaliste : un adversaire proche en cote parmi 6 tirés au hasard.
    const a = players[Math.floor(Math.random() * players.length)];
    const b = players
      .filter((p) => p !== a)
      .sort(() => Math.random() - 0.5)
      .slice(0, 6)
      .sort((x, y) => Math.abs(x.rating.rating - a.rating.rating) - Math.abs(y.rating.rating - a.rating.rating))[0];

    const roll = Math.random();
    const outcome =
      roll < 0.04 ? "DOUBLE_LOSS" : Math.random() < 1 / (1 + 10 ** ((b.skill - a.skill) / 400)) ? "P1_WIN" : "P2_WIN";
    const [newA, newB] = rateMatch(a.rating, b.rating, outcome === "P1_WIN" ? "A_WIN" : outcome === "P2_WIN" ? "B_WIN" : "DOUBLE_LOSS");

    await prisma.match.create({
      data: {
        player1Id: a.id,
        player2Id: b.id,
        status: "COMPLETED",
        outcome,
        score: outcome === "DOUBLE_LOSS" ? null : Math.random() < 0.45 ? "2-0" : "2-1",
        diceWinnerId: Math.random() < 0.5 ? a.id : b.id,
        conceded: outcome !== "DOUBLE_LOSS" && Math.random() < 0.05,
        timeExpired: outcome === "DOUBLE_LOSS",
        player1Ready: true,
        player2Ready: true,
        readyDeadline: at,
        startedAt: at,
        endsAt: new Date(at.getTime() + 50 * 60_000),
        finishedAt: new Date(at.getTime() + 35 * 60_000),
        createdAt: at,
        seats: { create: [{ seat: 0, userId: a.id, ready: true }, { seat: 1, userId: b.id, ready: true }] },
        ratingChanges: {
          create: [
            { userId: a.id, ratingBefore: a.rating.rating, ratingAfter: newA.rating, devBefore: a.rating.deviation, devAfter: newA.deviation, createdAt: at },
            { userId: b.id, ratingBefore: b.rating.rating, ratingAfter: newB.rating, devBefore: b.rating.deviation, devAfter: newB.deviation, createdAt: at },
          ],
        },
      },
    });

    for (const [player, next, won] of [
      [a, newA, outcome === "P1_WIN"],
      [b, newB, outcome === "P2_WIN"],
    ] as const) {
      player.rating = next;
      player.played += 1;
      if (won) player.wins += 1;
      else player.losses += 1;
      player.lastMatchAt = at;
    }
  }

  for (const p of players) {
    // Cotes de Yu-Gi-Oh! Standard (format des matchs de démonstration).
    const rating = {
      rating: p.rating.rating,
      ratingDeviation: p.rating.deviation,
      volatility: p.rating.volatility,
      matchesPlayed: p.played,
      wins: p.wins,
      losses: p.losses,
      lastMatchAt: p.lastMatchAt,
    };
    await prisma.playerRating.upsert({
      where: { userId_format: { userId: p.id, format: "YGO_STANDARD" } },
      create: { userId: p.id, format: "YGO_STANDARD", ...rating },
      update: rating,
    });
  }
  console.info(`🌱 ${players.length} joueurs et ${MATCH_COUNT} matchs de démonstration créés.`);
}

await (process.argv.includes("--reset") ? reset() : seed());
await prisma.$disconnect();
