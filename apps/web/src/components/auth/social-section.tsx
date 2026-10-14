import { connection } from "next/server";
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
      <OrSeparator />
    </>
  );
}
