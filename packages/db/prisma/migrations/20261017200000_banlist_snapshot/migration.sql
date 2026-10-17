-- CreateTable
CREATE TABLE "banlist_snapshot" (
    "format" "MatchFormat" NOT NULL,
    "entries" JSONB NOT NULL,
    "fresh" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "banlist_snapshot_pkey" PRIMARY KEY ("format")
);
