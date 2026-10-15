-- CreateTable
CREATE TABLE "season" (
    "number" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "season_pkey" PRIMARY KEY ("number")
);

-- CreateTable
CREATE TABLE "season_standing" (
    "id" TEXT NOT NULL,
    "seasonNumber" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "rating" DOUBLE PRECISION NOT NULL,
    "matchesPlayed" INTEGER NOT NULL,
    "wins" INTEGER NOT NULL,
    "losses" INTEGER NOT NULL,

    CONSTRAINT "season_standing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "season_standing_seasonNumber_rank_idx" ON "season_standing"("seasonNumber", "rank");

-- CreateIndex
CREATE INDEX "season_standing_userId_idx" ON "season_standing"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "season_standing_seasonNumber_userId_key" ON "season_standing"("seasonNumber", "userId");

-- AddForeignKey
ALTER TABLE "season_standing" ADD CONSTRAINT "season_standing_seasonNumber_fkey" FOREIGN KEY ("seasonNumber") REFERENCES "season"("number") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "season_standing" ADD CONSTRAINT "season_standing_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Saison 1 : commence avec le premier match joué (ou maintenant si la base est vide).
INSERT INTO "season" ("number", "startedAt") SELECT 1, COALESCE(MIN("createdAt"), now()) FROM "match";
