import "server-only";
import { type Algorithm, hash, verify } from "@node-rs/argon2";
import { prisma } from "@ygo/db";
import { verifyPassword as verifyLegacyScrypt } from "better-auth/crypto";

/**
 * Hachage des mots de passe : Argon2id, recommandation n° 1 de l'OWASP et de la RFC 9106, avec des
 * paramètres au-dessus du minimum OWASP (19 Mio, 2 passes) : 64 Mio de mémoire, 3 passes. Le calcul
 * natif tourne hors du fil principal de Node (pas de blocage du serveur pendant une connexion).
 * Sel aléatoire de 16 octets inclus dans le hachage (format PHC `$argon2id$v=19$m=…`).
 */
export const ARGON2_OPTIONS = {
  algorithm: 2 as Algorithm, // Algorithm.Argon2id (énumération `const enum`, inutilisable avec isolatedModules)
  memoryCost: 65_536, // Kio
  timeCost: 3,
  parallelism: 1,
} as const;

export function hashPassword(password: string) {
  return hash(password.normalize("NFKC"), ARGON2_OPTIONS);
}

/**
 * Vérifie un mot de passe. Les comptes créés avant le passage à Argon2id ont un hachage scrypt
 * (format Better Auth `sel:clé`) : vérifié tel quel, puis remplacé aussitôt par un hachage Argon2id.
 */
export async function verifyPassword({ hash: stored, password }: { hash: string; password: string }) {
  if (stored.startsWith("$argon2")) return verify(stored, password.normalize("NFKC"));
  const ok = await verifyLegacyScrypt({ hash: stored, password });
  if (ok) {
    await prisma.account.updateMany({
      where: { providerId: "credential", password: stored },
      data: { password: await hashPassword(password) },
    });
  }
  return ok;
}
