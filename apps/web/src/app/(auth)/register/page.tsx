import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard, OrSeparator } from "@/components/auth/auth-card";
import { SocialButtons } from "@/components/auth/social-buttons";
import { enabledSocialProviders } from "@/lib/social";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Inscription" };

export default function RegisterPage() {
  const hasSocial = enabledSocialProviders.discord || enabledSocialProviders.google;
  return (
    <AuthCard
      title="Créer un compte"
      description="Rejoignez le classement et affrontez des duellistes à votre niveau."
      footer={
        <span>
          Déjà inscrit ?{" "}
          <Link href="/login" className="text-primary hover:underline">
            Connexion
          </Link>
        </span>
      }
    >
      <SocialButtons providers={enabledSocialProviders} />
      {hasSocial && <OrSeparator />}
      <RegisterForm />
    </AuthCard>
  );
}
