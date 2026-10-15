import "server-only";
import { prisma } from "@ygo/db";
import { findForbiddenWord } from "@ygo/shared";

/**
 * Le pseudo contient-il un mot interdit (liste intégrée + liste des admins) ?
 * Pas de cache : la vérification est rare (inscription, choix ou changement de pseudo) et un mot
 * ajouté par un admin doit s'appliquer immédiatement, quelle que soit la partie du serveur qui vérifie.
 */
export async function isForbiddenUsername(username: string) {
  const extra = await prisma.forbiddenWord.findMany({ select: { word: true } });
  return findForbiddenWord(username, extra.map((w) => w.word)) !== null;
}
