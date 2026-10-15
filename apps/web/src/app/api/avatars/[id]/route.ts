import { prisma } from "@ygo/db";
import type { NextRequest } from "next/server";

/**
 * Photo de profil d'un joueur. L'adresse est versionnée (`?v=…`, voir lib/avatars) : la réponse peut donc
 * être mise en cache indéfiniment, une nouvelle photo ayant une nouvelle adresse.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/avatars/[id]">) {
  const { id } = await ctx.params;
  const avatar = await prisma.avatar.findUnique({ where: { userId: id }, select: { data: true, mimeType: true } });
  if (!avatar) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(avatar.data), {
    headers: {
      "content-type": avatar.mimeType,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
