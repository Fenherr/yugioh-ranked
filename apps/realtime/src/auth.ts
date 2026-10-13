export type AuthUser = { id: string };

/** Résout l'utilisateur à partir des cookies de la requête (null si non connecté). */
export type Authenticator = (cookieHeader: string) => Promise<AuthUser | null>;

/**
 * Vérifie la session Better Auth en interrogeant le site Next.js avec les cookies du navigateur.
 * Appelé une seule fois par connexion WebSocket.
 */
export function webSessionAuthenticator(webUrl: string): Authenticator {
  return async (cookieHeader) => {
    if (!cookieHeader) return null;
    const response = await fetch(`${webUrl}/api/auth/get-session`, { headers: { cookie: cookieHeader } });
    if (!response.ok) return null;
    const body = (await response.json()) as { user?: { id: string } } | null;
    return body?.user ? { id: body.user.id } : null;
  };
}
