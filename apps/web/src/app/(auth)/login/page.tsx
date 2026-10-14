import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { SocialSection } from "@/components/auth/social-section";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

export default function LoginPage() {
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
      <Suspense>
        <SocialSection />
      </Suspense>
      <LoginForm />
    </AuthCard>
  );
}
