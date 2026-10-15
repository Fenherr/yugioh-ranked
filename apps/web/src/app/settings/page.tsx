import { prisma } from "@ygo/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/session";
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
  const { allowSpectators, username } = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { allowSpectators: true, username: true },
  });
  return (
    <>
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
