"use server";

import { prisma } from "@ygo/db";
import { refresh } from "next/cache";
import { requireUser } from "@/lib/session";

export async function setAllowSpectatorsAction(allow: boolean): Promise<{ ok: boolean }> {
  const user = await requireUser();
  await prisma.user.update({ where: { id: user.id }, data: { allowSpectators: Boolean(allow) } });
  refresh();
  return { ok: true };
}
