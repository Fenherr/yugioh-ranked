import "server-only";
import { prisma } from "@ygo/db";
import sharp, { type Metadata } from "sharp";

/** Taille maximale du fichier envoyé (image d'origine, recadrée ensuite sur le serveur). */
export const AVATAR_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
/** Taille maximale de la photo enregistrée (256 × 256, WebP, animé pour un GIF). */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_SIZE = 256;
const MAX_FRAMES = 300;

/** Zone choisie par le joueur, en pixels de l'image d'origine (carré). */
export type AvatarCrop = { x: number; y: number; size: number };

export type AvatarResult = { ok: true; data: Uint8Array; mimeType: string } | { ok: false; error: "INVALID" | "TOO_BIG" };

/**
 * Recadre la photo sur la zone choisie et la réduit en 256 × 256 (WebP). Un GIF animé reste animé :
 * chaque image est recadrée et l'animation est conservée (WebP animé, plus léger que le GIF).
 */
export async function processAvatar(bytes: Uint8Array, crop: AvatarCrop): Promise<AvatarResult> {
  let meta: Metadata;
  try {
    meta = await sharp(bytes, { animated: true }).metadata();
  } catch {
    return { ok: false, error: "INVALID" };
  }
  if (!meta.format || !["jpeg", "png", "webp", "gif"].includes(meta.format) || !meta.width || !meta.height) {
    return { ok: false, error: "INVALID" };
  }
  const frames = meta.pages ?? 1;
  if (frames > MAX_FRAMES) return { ok: false, error: "TOO_BIG" };
  const width = meta.width;
  const height = meta.pageHeight ?? meta.height; // hauteur d'une image (les animations sont empilées)

  // Zone bornée à l'image : un carré entièrement dedans.
  const size = Math.max(1, Math.min(Math.round(crop.size) || Math.min(width, height), width, height));
  const left = Math.min(Math.max(0, Math.round(crop.x) || 0), width - size);
  const top = Math.min(Math.max(0, Math.round(crop.y) || 0), height - size);

  try {
    const data = await sharp(bytes, { animated: frames > 1 })
      .extract({ left, top, width: size, height: size })
      .resize(AVATAR_SIZE, AVATAR_SIZE)
      .webp({ quality: 80, effort: 4 })
      .toBuffer();
    if (data.length > AVATAR_MAX_BYTES) return { ok: false, error: "TOO_BIG" };
    return { ok: true, data: new Uint8Array(data), mimeType: "image/webp" };
  } catch {
    return { ok: false, error: "INVALID" };
  }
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
