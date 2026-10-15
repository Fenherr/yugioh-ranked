"use server";

import { prisma } from "@ygo/db";
import { refresh } from "next/cache";
import { activeMatchIdsOf } from "@/lib/admin";
import { cancelMatch, disconnectUser } from "@/lib/realtime-admin";
import { requireUser } from "@/lib/session";

export async function setAllowSpectatorsAction(allow: boolean): Promise<{ ok: boolean }> {
  const user = await requireUser();
  await prisma.user.update({ where: { id: user.id }, data: { allowSpectators: Boolean(allow) } });
  refresh();
  return { ok: true };
}

// Nom affiché à la place d'un compte supprimé (dans l'historique des adversaires).
const DELETED_PLAYER_NAME = "Joueur supprimé";

/**
 * Suppression du compte (droit à l'effacement, RGPD) : les données personnelles sont effacées et le compte
 * anonymisé. Les matchs passés sont conservés pour l'historique des adversaires, sous « Joueur supprimé ».
 */
export async function deleteAccountAction(confirmation: string): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  const me = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { username: true, role: true } });
  if (confirmation.trim().toLowerCase() !== me.username) {
    return { ok: false, message: "Le pseudo saisi ne correspond pas." };
  }
  if (me.role === "admin") {
    return { ok: false, message: "Un administrateur ne peut pas supprimer son compte ici : retirez d'abord son email de ADMIN_EMAILS." };
  }

  // Matchs en cours annulés (sans effet sur les cotes) et déconnexion du temps réel.
  for (const matchId of await activeMatchIdsOf(user.id)) await cancelMatch(matchId, user.id);
  await disconnectUser(user.id);

  await prisma.$transaction([
    prisma.chatMessage.deleteMany({ where: { authorId: user.id } }),
    prisma.directMessage.deleteMany({ where: { OR: [{ senderId: user.id }, { recipientId: user.id }] } }),
    prisma.friendship.deleteMany({ where: { OR: [{ requesterId: user.id }, { addresseeId: user.id }] } }),
    prisma.session.deleteMany({ where: { userId: user.id } }),
    prisma.account.deleteMany({ where: { userId: user.id } }),
    prisma.verification.deleteMany({ where: { identifier: { contains: user.email } } }),
    prisma.user.update({
      where: { id: user.id },
      data: {
        name: DELETED_PLAYER_NAME,
        email: `supprime-${user.id}@deleted.invalid`,
        emailVerified: false,
        image: null,
        username: null,
        displayUsername: DELETED_PLAYER_NAME,
        role: "user",
        allowSpectators: false,
      },
    }),
  ]);
  return { ok: true, message: "Votre compte a été supprimé." };
}
