-- AlterTable
ALTER TABLE "match" ADD COLUMN     "live" JSONB,
ADD COLUMN     "liveVersion" INTEGER NOT NULL DEFAULT 0;
