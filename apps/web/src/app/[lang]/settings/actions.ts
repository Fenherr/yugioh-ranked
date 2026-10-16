"use server";

import { prisma } from "@ygo/db";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { activeMatchIdsOf } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { AVATAR_MAX_BYTES, detectImageType, removeAvatar, saveAvatar } from "@/lib/avatars";
import { getActionT } from "@/i18n/server";
import { isForbiddenUsername } from "@/lib/forbidden-words";
import { cancelMatch, disconnectUser } from "@/lib/realtime-admin";
import { requireUser } from "@/lib/session";
import { USERNAME_CHANGE_COOLDOWN_DAYS, USERNAME_MAX, USERNAME_MIN, USERNAME_PATTERN } from "@/lib/username";

type Result = { ok: boolean; message: string };
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Changement de pseudo : format, mots interdits, disponibilité, et au plus un changement tous les
 * USERNAME_CHANGE_COOLDOWN_DAYS jours (un simple changement de majuscules reste libre). L'ancien pseudo redevient libre.
 */
export async function changeUsernameAction(raw: string): Promise<Result> {
  const user = await requireUser();
  const t = await getActionT();
  const wanted = String(raw ?? "").trim();
  if (wanted.length < USERNAME_MIN || wanted.length > USERNAME_MAX || !USERNAME_PATTERN.test(wanted)) {
    return { ok: false, message: t("username.hint", { min: USERNAME_MIN, max: USERNAME_MAX }) };
  }
  if (await isForbiddenUsername(wanted)) return { ok: false, message: t("username.forbidden") };

  const me = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { username: true, displayUsername: true, usernameChangedAt: true },
  });
  const normalized = wanted.toLowerCase();
  if (normalized === me.username) {
    if (wanted === me.displayUsername) return { ok: false, message: t("settings.username.same") };
    await prisma.user.update({ where: { id: user.id }, data: { displayUsername: wanted } });
    refresh();
    return { ok: true, message: t("settings.username.updated") };
  }

  const nextChange = me.usernameChangedAt && new Date(me.usernameChangedAt.getTime() + USERNAME_CHANGE_COOLDOWN_DAYS * DAY_MS);
  if (nextChange && nextChange > new Date()) {
    const date = nextChange.toLocaleDateString(t.intl, { day: "numeric", month: "long" });
    return { ok: false, message: t("settings.username.wait", { date }) };
  }
  try {
    await prisma.user.update({
      where: { id: user.id },
      data: { username: normalized, displayUsername: wanted, name: wanted, usernameChangedAt: new Date() },
    });
  } catch {
    return { ok: false, message: t("username.taken") }; // contrainte d'unicité
  }
  refresh();
  return { ok: true, message: t("settings.username.changed", { name: wanted }) };
}

/** Nouvelle photo de profil (déjà recadrée en carré et compressée par le navigateur). */
export async function uploadAvatarAction(form: FormData): Promise<Result> {
  const user = await requireUser();
  const t = await getActionT();
  const file = form.get("avatar");
  if (!(file instanceof File) || file.size === 0 || file.size > AVATAR_MAX_BYTES) {
    return { ok: false, message: t("settings.avatar.tooBig") };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = detectImageType(bytes);
  if (!mimeType) return { ok: false, message: t("settings.avatar.invalid") };
  await saveAvatar(user.id, bytes, mimeType);
  refresh();
  return { ok: true, message: t("settings.avatar.saved") };
}

export async function removeAvatarAction(): Promise<Result> {
  const user = await requireUser();
  const t = await getActionT();
  await removeAvatar(user.id);
  refresh();
  return { ok: true, message: t("settings.avatar.removed") };
}

/** Ajout d'un mot de passe à un compte créé avec Discord ou Google. */
export async function setPasswordAction(newPassword: string): Promise<Result> {
  await requireUser();
  const t = await getActionT();
  if (typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 128) {
    return { ok: false, message: t("settings.password.length") };
  }
  try {
    await auth.api.setPassword({ body: { newPassword }, headers: await headers() });
  } catch {
    return { ok: false, message: t("settings.password.exists") };
  }
  refresh();
  return { ok: true, message: t("settings.password.set") };
}

/** Préférences du compte modifiables par un simple interrupteur. */
const PREFERENCES = ["allowSpectators", "profilePrivate", "equalCameraSize"] as const;
export type Preference = (typeof PREFERENCES)[number];

export async function setPreferenceAction(preference: Preference, value: boolean): Promise<{ ok: boolean }> {
  const user = await requireUser();
  if (!PREFERENCES.includes(preference)) return { ok: false };
  await prisma.user.update({ where: { id: user.id }, data: { [preference]: value === true } });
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
  const t = await getActionT();
  const me = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { username: true, role: true } });
  if (confirmation.trim().toLowerCase() !== me.username) {
    return { ok: false, message: t("settings.delete.mismatch") };
  }
  if (me.role === "admin") {
    return { ok: false, message: t("settings.delete.admin") };
  }

  // Matchs en cours annulés (sans effet sur les cotes) et déconnexion du temps réel.
  for (const matchId of await activeMatchIdsOf(user.id)) await cancelMatch(matchId, user.id);
  await disconnectUser(user.id);

  await prisma.$transaction([
    prisma.chatMessage.deleteMany({ where: { authorId: user.id } }),
    prisma.avatar.deleteMany({ where: { userId: user.id } }),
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
  return { ok: true, message: t("settings.delete.done") };
}
