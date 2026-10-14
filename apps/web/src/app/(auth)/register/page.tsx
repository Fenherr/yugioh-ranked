import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { SocialSection } from "@/components/auth/social-section";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Inscription" };

export default function RegisterPage() {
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
      <Suspense>
        <SocialSection />
      </Suspense>
      <RegisterForm />
    </AuthCard>
  );
}
