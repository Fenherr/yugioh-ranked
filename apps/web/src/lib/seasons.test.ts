// Effacement total du classement, testé contre la base de développement dans une transaction annulée :
// aucune donnée n'est réellement supprimée. Lancé par `npm run test:unit -w web` (Docker requis).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "@ygo/db";
import { wipeRankedWith } from "./seasons";

const ROLLBACK = new Error("rollback");

test("effacement total : matchs classés et saisons supprimés, cotes remises à zéro, le reste conservé", async () => {
  const outcome = prisma.$transaction(async (tx) => {
    const [a, b] = [randomUUID(), randomUUID()];
    for (const id of [a, b]) {
      await tx.user.create({
        data: { id, name: id, email: `${id}@example.test`, rating: 1800, matchesPlayed: 12, wins: 9, losses: 3 },
      });
    }
    const match = (ranked: boolean) =>
      tx.match.create({
        data: { player1Id: a, player2Id: b, ranked, status: "COMPLETED", outcome: "P1_WIN", readyDeadline: new Date() },
      });
    const ranked = await match(true);
    const unranked = await match(false);
    await tx.ratingChange.create({
      data: { matchId: ranked.id, userId: a, ratingBefore: 1780, ratingAfter: 1800, devBefore: 60, devAfter: 58 },
    });
    await tx.friendship.create({ data: { requesterId: a, addresseeId: b, status: "ACCEPTED" } });
    const lastSeason = await tx.season.findFirst({ orderBy: { number: "desc" } });
    await tx.season.create({ data: { number: (lastSeason?.number ?? 0) + 1 } });

    await wipeRankedWith(tx);

    assert.equal(await tx.match.count({ where: { id: ranked.id } }), 0);
    assert.equal(await tx.ratingChange.count({ where: { matchId: ranked.id } }), 0);
    assert.equal(await tx.match.count({ where: { id: unranked.id } }), 1, "matchs non classés conservés");
    assert.equal(await tx.friendship.count({ where: { requesterId: a } }), 1, "amis conservés");
    assert.deepEqual(
      (await tx.season.findMany({ select: { number: true, endedAt: true } })).map((s) => [s.number, s.endedAt]),
      [[1, null]],
    );
    const player = await tx.user.findUniqueOrThrow({ where: { id: a } });
    assert.equal(player.rating, 1500);
    assert.equal(player.ratingDeviation, 350);
    assert.deepEqual([player.matchesPlayed, player.wins, player.losses], [0, 0, 0]);
    throw ROLLBACK;
  });
  await assert.rejects(outcome, (error) => error === ROLLBACK);
  await prisma.$disconnect();
});
