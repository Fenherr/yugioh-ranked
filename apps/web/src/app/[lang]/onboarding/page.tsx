import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { getT } from "@/i18n/server";
import { requireUser } from "@/lib/session";
import { OnboardingForm } from "./onboarding-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("auth.onboarding.title") };
}

export default async function OnboardingPage() {
  const t = await getT();
  return (
    <AuthCard title={t("auth.onboarding.title")} description={t("auth.onboarding.description")}>
      <Suspense>
        <OnboardingGate />
      </Suspense>
    </AuthCard>
  );
}

async function OnboardingGate() {
  const user = await requireUser({ allowMissingUsername: true });
  if (user.username) redirect("/play");
  return <OnboardingForm />;
}
