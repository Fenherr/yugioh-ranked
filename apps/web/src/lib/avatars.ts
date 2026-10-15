import "server-only";
import { prisma } from "@ygo/db";

/** Taille maximale d'une photo reçue (l'image est déjà réduite à 256 × 256 dans le navigateur). */
export const AVATAR_MAX_BYTES = 200 * 1024;

/** Type d'image d'après sa signature (on ne se fie pas au type annoncé par le navigateur). */
export function detectImageType(bytes: Uint8Array): "image/webp" | "image/png" | "image/jpeg" | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/** Enregistre la photo et fait pointer `user.image` vers sa nouvelle adresse (versionnée pour le cache). */
export async function saveAvatar(userId: string, bytes: Uint8Array, mimeType: string) {
  const data = new Uint8Array(bytes);
  await prisma.$transaction([
    prisma.avatar.upsert({ where: { userId }, create: { userId, data, mimeType }, update: { data, mimeType } }),
    prisma.user.update({ where: { id: userId }, data: { image: `/api/avatars/${userId}?v=${Date.now()}` } }),
  ]);
}

/** Retire la photo (envoyée ou venant de Discord / Google) : le joueur revient à ses initiales. */
export async function removeAvatar(userId: string) {
  await prisma.$transaction([
    prisma.avatar.deleteMany({ where: { userId } }),
    prisma.user.update({ where: { id: userId }, data: { image: null } }),
  ]);
}
