-- AddForeignKey
ALTER TABLE "judge_call" ADD CONSTRAINT "judge_call_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "judge_call" ADD CONSTRAINT "judge_call_judgeId_fkey" FOREIGN KEY ("judgeId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
