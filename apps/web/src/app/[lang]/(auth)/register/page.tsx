import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { SocialSection } from "@/components/auth/social-section";
import { getT } from "@/i18n/server";
import { RegisterForm } from "./register-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("nav.register") };
}

export default async function RegisterPage() {
  const t = await getT();
  return (
    <AuthCard
      title={t("auth.register.title")}
      description={t("auth.register.description")}
      footer={
        <span>
          {t("auth.register.haveAccount")}{" "}
          <Link href="/login" className="text-primary hover:underline">
            {t("nav.login")}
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
