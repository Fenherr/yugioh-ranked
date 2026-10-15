import { prisma } from "@ygo/db";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/session";
import { USERNAME_CHANGE_COOLDOWN_DAYS } from "@/lib/username";
import { PasswordForm, UsernameForm } from "./account-forms";
import { DeleteAccount } from "./delete-account";
import { SpectatorToggle } from "./spectator-toggle";

export const metadata: Metadata = { title: "Réglages" };

export default function SettingsPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <h1 className="text-2xl font-semibold">Réglages</h1>
      <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-muted" />}>
        <Settings />
      </Suspense>
    </div>
  );
}

async function Settings() {
  const user = await requireUser();
  await connection();
  const [{ allowSpectators, username, displayUsername, usernameChangedAt }, credentials] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { allowSpectators: true, username: true, displayUsername: true, usernameChangedAt: true },
    }),
    prisma.account.count({ where: { userId: user.id, providerId: "credential" } }),
  ]);
  const nextChange = usernameChangedAt && new Date(usernameChangedAt.getTime() + USERNAME_CHANGE_COOLDOWN_DAYS * 86_400_000);
  return (
    <>
    {username && (
      <Card>
        <CardHeader>
          <CardTitle>Pseudo</CardTitle>
          <CardDescription>
            Votre nom sur le site (profil, classement, matchs). Les insultes, propos haineux et noms laissant croire à un
            compte officiel sont refusés.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <UsernameForm
            current={displayUsername ?? username}
            nextChange={
              nextChange && nextChange > new Date()
                ? nextChange.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })
                : null
            }
          />
        </CardContent>
      </Card>
    )}
    <Card>
      <CardHeader>
        <CardTitle>Mot de passe</CardTitle>
        <CardDescription>
          {credentials > 0
            ? "Changer votre mot de passe déconnecte vos autres appareils."
            : "Vous vous connectez avec Discord ou Google. Définissez un mot de passe pour pouvoir aussi vous connecter avec votre email."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <PasswordForm hasPassword={credentials > 0} />
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <CardTitle>Spectateurs</CardTitle>
        <CardDescription>
          Les membres connectés peuvent regarder les matchs en direct (vos deux caméras et vos voix). Si vous ou votre
          adversaire refusez, le match n&apos;est pas visible. Le chat entre joueurs reste toujours privé.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <SpectatorToggle initial={allowSpectators} />
      </CardContent>
    </Card>
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle>Supprimer mon compte</CardTitle>
        <CardDescription>
          Votre email, votre pseudo, vos connexions et vos messages de chat seront effacés immédiatement et
          définitivement. Vos matchs passés resteront dans l&apos;historique de vos adversaires sous « Joueur supprimé ».
          Vos matchs en cours seront annulés.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DeleteAccount username={username ?? ""} />
      </CardContent>
    </Card>
    </>
  );
}
