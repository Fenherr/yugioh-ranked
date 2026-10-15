import Link from "next/link";
import { connection } from "next/server";
import { rich } from "@/i18n/rich";
import { getT } from "@/i18n/server";
import { MIN_AGE } from "@/lib/legal";
import { getEnabledSocialProviders } from "@/lib/social";
import { OrSeparator } from "./auth-card";
import { SocialButtons } from "./social-buttons";

/**
 * Boutons Discord / Google, selon la configuration lue au démarrage du serveur (pas au build) :
 * une même image Docker sert ainsi n'importe quelle configuration. À placer dans un <Suspense>.
 */
export async function SocialSection() {
  await connection();
  const t = await getT();
  const providers = getEnabledSocialProviders();
  if (!providers.discord && !providers.google) return null;
  return (
    <>
      <SocialButtons providers={providers} />
      <p className="text-center text-xs text-muted-foreground">
        {rich(t("auth.social.terms", { age: MIN_AGE }), {
          terms: (c) => (
            <Link href="/cgu" className="text-primary hover:underline">
              {c}
            </Link>
          ),
          privacy: (c) => (
            <Link href="/confidentialite" className="text-primary hover:underline">
              {c}
            </Link>
          ),
        })}
      </p>
      <OrSeparator label={t("common.or")} />
    </>
  );
}
