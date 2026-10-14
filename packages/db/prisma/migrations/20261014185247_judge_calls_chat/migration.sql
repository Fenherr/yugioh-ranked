-- CreateEnum
CREATE TYPE "JudgeCallStatus" AS ENUM ('OPEN', 'TAKEN', 'CLOSED');

-- CreateTable
CREATE TABLE "judge_call" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "openedById" TEXT NOT NULL,
    "judgeId" TEXT,
    "status" "JudgeCallStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "takenAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "judge_call_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_message" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_message_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "judge_call_status_createdAt_idx" ON "judge_call"("status", "createdAt");

-- CreateIndex
CREATE INDEX "judge_call_matchId_idx" ON "judge_call"("matchId");

-- CreateIndex
CREATE INDEX "chat_message_matchId_createdAt_idx" ON "chat_message"("matchId", "createdAt");

-- AddForeignKey
ALTER TABLE "judge_call" ADD CONSTRAINT "judge_call_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "match"("id") ON DELETE CASCADE ON UPDATE CASCADE;
