// Effacement total du classement d'un format, testé contre la base de développement dans une transaction annulée :
// aucune donnée n'est réellement supprimée. Lancé par `npm run test:unit -w web` (Docker requis).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "@ygo/db";
import { wipeRankedWith } from "./seasons";

const ROLLBACK = new Error("rollback");

test("effacement d'un format : ses matchs classés, saisons et cotes supprimés, les autres formats conservés", async () => {
  const outcome = prisma.$transaction(async (tx) => {
    const [a, b] = [randomUUID(), randomUUID()];
    for (const id of [a, b]) {
      await tx.user.create({
        data: {
          id,
          name: id,
          email: `${id}@example.test`,
          ratings: {
            create: [
              { format: "YGO_STANDARD", rating: 1800, matchesPlayed: 12, wins: 9, losses: 3 },
              { format: "YGO_GENESYS", rating: 1650, matchesPlayed: 6, wins: 4, losses: 2 },
            ],
          },
        },
      });
    }
    const match = (ranked: boolean, format: "YGO_STANDARD" | "YGO_GENESYS") =>
      tx.match.create({
        data: { player1Id: a, player2Id: b, ranked, format, status: "COMPLETED", outcome: "P1_WIN", readyDeadline: new Date() },
      });
    const ranked = await match(true, "YGO_STANDARD");
    const unranked = await match(false, "YGO_STANDARD");
    const genesys = await match(true, "YGO_GENESYS");
    await tx.ratingChange.create({
      data: { matchId: ranked.id, userId: a, ratingBefore: 1780, ratingAfter: 1800, devBefore: 60, devAfter: 58 },
    });
    await tx.friendship.create({ data: { requesterId: a, addresseeId: b, status: "ACCEPTED" } });
    const lastSeason = await tx.season.findFirst({ where: { format: "YGO_STANDARD" }, orderBy: { number: "desc" } });
    await tx.season.create({ data: { format: "YGO_STANDARD", number: (lastSeason?.number ?? 0) + 1 } });
    const genesysSeasons = await tx.season.count({ where: { format: "YGO_GENESYS" } });

    await wipeRankedWith(tx, "YGO_STANDARD");

    assert.equal(await tx.match.count({ where: { id: ranked.id } }), 0);
    assert.equal(await tx.ratingChange.count({ where: { matchId: ranked.id } }), 0);
    assert.equal(await tx.match.count({ where: { id: unranked.id } }), 1, "matchs non classés conservés");
    assert.equal(await tx.match.count({ where: { id: genesys.id } }), 1, "matchs des autres formats conservés");
    assert.equal(await tx.friendship.count({ where: { requesterId: a } }), 1, "amis conservés");
    assert.deepEqual(
      (await tx.season.findMany({ where: { format: "YGO_STANDARD" }, select: { number: true, endedAt: true } })).map((s) => [s.number, s.endedAt]),
      [[1, null]],
    );
    assert.equal(await tx.season.count({ where: { format: "YGO_GENESYS" } }), genesysSeasons, "saisons Genesys conservées");
    assert.equal(await tx.playerRating.count({ where: { userId: a, format: "YGO_STANDARD" } }), 0, "cote Standard remise à zéro");
    const kept = await tx.playerRating.findUniqueOrThrow({ where: { userId_format: { userId: a, format: "YGO_GENESYS" } } });
    assert.equal(kept.rating, 1650, "cote Genesys conservée");
    throw ROLLBACK;
  });
  await assert.rejects(outcome, (error) => error === ROLLBACK);
  await prisma.$disconnect();
});
