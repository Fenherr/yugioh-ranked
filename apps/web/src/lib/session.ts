import "server-only";
import { headers } from "next/headers";
import { canJudge, canModerate } from "@ygo/shared";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "./auth";

// Couche d'accès aux données : toute vérification d'auth côté serveur passe par ici.
export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

/** Exige un utilisateur connecté (et, par défaut, ayant choisi son pseudo). */
export async function requireUser({ allowMissingUsername = false } = {}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!session.user.username && !allowMissingUsername) redirect("/onboarding");
  return session.user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  return user;
}

/** Judges (arbitres), modérateurs et administrateurs. */
export async function requireJudge() {
  const user = await requireUser();
  if (!canJudge(user.role)) redirect("/");
  return user;
}

/** Modérateurs et administrateurs. */
export async function requireModerator() {
  const user = await requireUser();
  if (!canModerate(user.role)) redirect("/");
  return user;
}
