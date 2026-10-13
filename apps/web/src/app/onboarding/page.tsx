import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { requireUser } from "@/lib/session";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = { title: "Choisir un pseudo" };

export default function OnboardingPage() {
  return (
    <AuthCard
      title="Choisissez votre pseudo"
      description="C'est le nom que verront vos adversaires et qui apparaîtra dans le classement."
    >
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
