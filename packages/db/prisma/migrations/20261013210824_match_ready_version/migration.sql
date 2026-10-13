/*
  Warnings:

  - Added the required column `updatedAt` to the `match` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "match" ADD COLUMN     "player1Ready" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "player2Ready" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;
