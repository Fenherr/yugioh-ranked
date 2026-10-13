import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard, OrSeparator } from "@/components/auth/auth-card";
import { SocialButtons } from "@/components/auth/social-buttons";
import { enabledSocialProviders } from "@/lib/social";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

export default function LoginPage() {
  const hasSocial = enabledSocialProviders.discord || enabledSocialProviders.google;
  return (
    <AuthCard
      title="Connexion"
      description="Content de vous revoir, duelliste."
      footer={
        <span>
          Pas encore de compte ?{" "}
          <Link href="/register" className="text-primary hover:underline">
            Inscription
          </Link>
        </span>
      }
    >
      <SocialButtons providers={enabledSocialProviders} />
      {hasSocial && <OrSeparator />}
      <LoginForm />
    </AuthCard>
  );
}
