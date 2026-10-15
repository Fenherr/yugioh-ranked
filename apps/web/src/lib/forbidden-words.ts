import "server-only";
import { prisma } from "@ygo/db";
import { findForbiddenWord } from "@ygo/shared";

const CACHE_MS = 60_000;
let cache: { words: string[]; at: number } | null = null;

/** Mots interdits ajoutés par les admins (mis en cache une minute). */
async function adminWords() {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const rows = await prisma.forbiddenWord.findMany({ select: { word: true } });
    cache = { words: rows.map((r) => r.word), at: Date.now() };
  }
  return cache.words;
}

/** À appeler après une modification de la liste par un admin. */
export function invalidateForbiddenWords() {
  cache = null;
}

/** Le pseudo contient-il un mot interdit (liste intégrée + liste des admins) ? */
export async function isForbiddenUsername(username: string) {
  return findForbiddenWord(username, await adminWords()) !== null;
}
