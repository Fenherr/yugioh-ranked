import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

// Vérification optimiste (présence du cookie) : la vraie vérification se fait côté serveur via lib/session.
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/play/:path*", "/match/:path*", "/onboarding", "/settings/:path*", "/admin/:path*", "/judge/:path*", "/watch/:path*"],
};
