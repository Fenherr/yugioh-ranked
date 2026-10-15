import Link from "next/link";
import { connection } from "next/server";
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
  const providers = getEnabledSocialProviders();
  if (!providers.discord && !providers.google) return null;
  return (
    <>
      <SocialButtons providers={providers} />
      <p className="text-center text-xs text-muted-foreground">
        En continuant avec Discord ou Google, vous confirmez avoir {MIN_AGE} ans ou plus et acceptez les{" "}
        <Link href="/cgu" className="text-primary hover:underline">
          conditions d&apos;utilisation
        </Link>{" "}
        et la{" "}
        <Link href="/confidentialite" className="text-primary hover:underline">
          politique de confidentialité
        </Link>
        .
      </p>
      <OrSeparator />
    </>
  );
}
