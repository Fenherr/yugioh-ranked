import "server-only";

// Un fournisseur OAuth n'est proposé que si ses identifiants sont configurés dans le .env.
export function getEnabledSocialProviders() {
  return {
    discord: Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET),
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  };
}

export type SocialProviders = ReturnType<typeof getEnabledSocialProviders>;
