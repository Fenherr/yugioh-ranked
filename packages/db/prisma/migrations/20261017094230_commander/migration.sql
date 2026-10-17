-- CreateEnum
CREATE TYPE "GameKind" AS ENUM ('YUGIOH', 'MTG_COMMANDER');

-- AlterTable
ALTER TABLE "match" ADD COLUMN     "confirmedBy" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "declaredWinnerId" TEXT,
ADD COLUMN     "game" "GameKind" NOT NULL DEFAULT 'YUGIOH',
ADD COLUMN     "playerCount" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "winnerId" TEXT;

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "judgeGames" "GameKind"[] DEFAULT ARRAY[]::"GameKind"[];

-- CreateTable
CREATE TABLE "match_seat" (
    "matchId" TEXT NOT NULL,
    "seat" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "ready" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "match_seat_pkey" PRIMARY KEY ("matchId","seat")
);

-- CreateIndex
CREATE INDEX "match_seat_userId_idx" ON "match_seat"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "match_seat_matchId_userId_key" ON "match_seat"("matchId", "userId");

-- CreateIndex
CREATE INDEX "match_game_status_idx" ON "match"("game", "status");

-- AddForeignKey
ALTER TABLE "match_seat" ADD CONSTRAINT "match_seat_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_seat" ADD CONSTRAINT "match_seat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rattrapage : les duels Yu-Gi-Oh! existants ont deux sièges (player1 = siège 0, player2 = siège 1).
INSERT INTO "match_seat" ("matchId", "seat", "userId", "ready")
SELECT "id", 0, "player1Id", "player1Ready" FROM "match"
UNION ALL
SELECT "id", 1, "player2Id", "player2Ready" FROM "match";
