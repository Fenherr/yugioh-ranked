-- Formats de jeu, classement par format et saisons par format.

-- CreateEnum
CREATE TYPE "MatchFormat" AS ENUM ('YGO_STANDARD', 'YGO_GENESYS', 'YGO_EDISON', 'MTG_STANDARD', 'MTG_PAUPER', 'MTG_COMMANDER');

-- Le jeu « Magic » regroupe désormais plusieurs formats (Commander, Standard, Pauper).
ALTER TYPE "GameKind" RENAME VALUE 'MTG_COMMANDER' TO 'MAGIC';

-- Format de chaque match : les parties de Magic existantes sont des parties de Commander.
ALTER TABLE "match" ADD COLUMN "format" "MatchFormat" NOT NULL DEFAULT 'YGO_STANDARD';
UPDATE "match" SET "format" = 'MTG_COMMANDER' WHERE "game" = 'MAGIC';
CREATE INDEX "match_format_status_idx" ON "match"("format", "status");

-- Cote par format.
CREATE TABLE "player_rating" (
    "userId" TEXT NOT NULL,
    "format" "MatchFormat" NOT NULL,
    "rating" DOUBLE PRECISION NOT NULL DEFAULT 1500,
    "ratingDeviation" DOUBLE PRECISION NOT NULL DEFAULT 350,
    "volatility" DOUBLE PRECISION NOT NULL DEFAULT 0.06,
    "matchesPlayed" INTEGER NOT NULL DEFAULT 0,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "lastMatchAt" TIMESTAMP(3),

    CONSTRAINT "player_rating_pkey" PRIMARY KEY ("userId","format")
);
CREATE INDEX "player_rating_format_rating_idx" ON "player_rating"("format", "rating");
ALTER TABLE "player_rating" ADD CONSTRAINT "player_rating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Les cotes existantes deviennent celles de Yu-Gi-Oh! Standard (joueurs ayant déjà joué ou dont la cote a bougé).
INSERT INTO "player_rating" ("userId", "format", "rating", "ratingDeviation", "volatility", "matchesPlayed", "wins", "losses", "lastMatchAt")
SELECT "id", 'YGO_STANDARD', "rating", "ratingDeviation", "volatility", "matchesPlayed", "wins", "losses", "lastMatchAt"
FROM "user"
WHERE "matchesPlayed" > 0 OR "lastMatchAt" IS NOT NULL OR "rating" <> 1500 OR "ratingDeviation" <> 350;

DROP INDEX "user_rating_idx";
ALTER TABLE "user" DROP COLUMN "lastMatchAt",
DROP COLUMN "losses",
DROP COLUMN "matchesPlayed",
DROP COLUMN "rating",
DROP COLUMN "ratingDeviation",
DROP COLUMN "volatility",
DROP COLUMN "wins";

-- Saisons par format : les saisons existantes sont celles de Yu-Gi-Oh! Standard.
ALTER TABLE "season_standing" DROP CONSTRAINT "season_standing_seasonNumber_fkey";
DROP INDEX "season_standing_seasonNumber_rank_idx";
DROP INDEX "season_standing_seasonNumber_userId_key";

ALTER TABLE "season" DROP CONSTRAINT "season_pkey",
ADD COLUMN "format" "MatchFormat" NOT NULL DEFAULT 'YGO_STANDARD',
ADD CONSTRAINT "season_pkey" PRIMARY KEY ("format", "number");

ALTER TABLE "season_standing" ADD COLUMN "format" "MatchFormat" NOT NULL DEFAULT 'YGO_STANDARD';
CREATE INDEX "season_standing_format_seasonNumber_rank_idx" ON "season_standing"("format", "seasonNumber", "rank");
CREATE UNIQUE INDEX "season_standing_format_seasonNumber_userId_key" ON "season_standing"("format", "seasonNumber", "userId");
ALTER TABLE "season_standing" ADD CONSTRAINT "season_standing_format_seasonNumber_fkey" FOREIGN KEY ("format", "seasonNumber") REFERENCES "season"("format", "number") ON DELETE CASCADE ON UPDATE CASCADE;

-- Une saison 1 en cours pour chaque nouveau format classé.
INSERT INTO "season" ("format", "number", "startedAt")
SELECT f::"MatchFormat", 1, CURRENT_TIMESTAMP
FROM unnest(ARRAY['YGO_GENESYS', 'YGO_EDISON', 'MTG_STANDARD', 'MTG_PAUPER']) AS f
WHERE NOT EXISTS (SELECT 1 FROM "season" s WHERE s."format" = f::"MatchFormat");
