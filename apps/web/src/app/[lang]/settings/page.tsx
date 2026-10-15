import { prisma } from "@ygo/db";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LanguageSwitcher } from "@/components/language-switcher";
import { getT } from "@/i18n/server";
import { requireUser } from "@/lib/session";
import { USERNAME_CHANGE_COOLDOWN_DAYS } from "@/lib/username";
import { AvatarForm, PasswordForm, UsernameForm } from "./account-forms";
import { DeleteAccount } from "./delete-account";
import { SpectatorToggle } from "./spectator-toggle";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("nav.settings") };
}

export default async function SettingsPage() {
  const t = await getT();
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <h1 className="text-2xl font-semibold">{t("nav.settings")}</h1>
      <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-muted" />}>
        <Settings />
      </Suspense>
    </div>
  );
}

async function Settings() {
  const user = await requireUser();
  await connection();
  const t = await getT();
  const [{ allowSpectators, username, displayUsername, usernameChangedAt, image }, credentials] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { allowSpectators: true, username: true, displayUsername: true, usernameChangedAt: true, image: true },
    }),
    prisma.account.count({ where: { userId: user.id, providerId: "credential" } }),
  ]);
  const nextChange = usernameChangedAt && new Date(usernameChangedAt.getTime() + USERNAME_CHANGE_COOLDOWN_DAYS * 86_400_000);
  return (
    <>
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.avatar.title")}</CardTitle>
        <CardDescription>{t("settings.avatar.text")}</CardDescription>
      </CardHeader>
      <CardContent>
        <AvatarForm image={image} name={displayUsername ?? username ?? "?"} />
      </CardContent>
    </Card>
    {username && (
      <Card>
        <CardHeader>
          <CardTitle>{t("auth.username")}</CardTitle>
          <CardDescription>{t("settings.username.text")}</CardDescription>
        </CardHeader>
        <CardContent>
          <UsernameForm
            current={displayUsername ?? username}
            nextChange={
              nextChange && nextChange > new Date()
                ? nextChange.toLocaleDateString(t.intl, { day: "numeric", month: "long", year: "numeric" })
                : null
            }
          />
        </CardContent>
      </Card>
    )}
    <Card>
      <CardHeader>
        <CardTitle>{t("auth.password")}</CardTitle>
        <CardDescription>{credentials > 0 ? t("settings.password.text") : t("settings.password.oauthText")}</CardDescription>
      </CardHeader>
      <CardContent>
        <PasswordForm hasPassword={credentials > 0} />
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <CardTitle>{t("footer.language")}</CardTitle>
        <CardDescription>{t("settings.languageText")}</CardDescription>
      </CardHeader>
      <CardContent>
        <LanguageSwitcher className="flex items-center gap-2 text-sm" />
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.spectators.title")}</CardTitle>
        <CardDescription>{t("settings.spectators.text")}</CardDescription>
      </CardHeader>
      <CardContent>
        <SpectatorToggle initial={allowSpectators} />
      </CardContent>
    </Card>
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle>{t("settings.delete.title")}</CardTitle>
        <CardDescription>{t("settings.delete.text")}</CardDescription>
      </CardHeader>
      <CardContent>
        <DeleteAccount username={username ?? ""} />
      </CardContent>
    </Card>
    </>
  );
}
