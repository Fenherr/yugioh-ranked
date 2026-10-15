import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { isLocale, LOCALE_COOKIE, LOCALES, matchLocale } from "./i18n/config";

/** Pages réservées aux joueurs connectés (vérification optimiste ; la vraie se fait côté serveur via lib/session). */
const PROTECTED = ["/play", "/match", "/onboarding", "/settings", "/admin", "/judge", "/watch"];

/**
 * 1. Accès aux pages protégées sans cookie de session → page de connexion.
 * 2. Langue : les adresses restent sans préfixe (« /play ») ; la page est servie, par réécriture interne,
 *    depuis `/[lang]/play` selon le cookie de langue, sinon la langue du navigateur.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const prefix = LOCALES.find((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`));
  const path = prefix ? pathname.slice(prefix.length + 1) || "/" : pathname;

  if (PROTECTED.some((p) => path === p || path.startsWith(`${p}/`)) && !getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (prefix) return NextResponse.next(); // adresse déjà localisée (/en/play)

  const cookie = request.cookies.get(LOCALE_COOKIE)?.value;
  const locale = isLocale(cookie) ? cookie : matchLocale(request.headers.get("accept-language"));
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  // Tout sauf l'API, les fichiers internes de Next, le temps réel et les fichiers statiques (avec extension).
  matcher: ["/((?!api|_next|socket\\.io|.*\\..*).*)"],
};
