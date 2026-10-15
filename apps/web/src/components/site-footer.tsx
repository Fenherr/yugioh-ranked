import Link from "next/link";
import { LEGAL_LINKS } from "@/lib/legal";
import { SITE_NAME } from "@/lib/site";

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 text-xs text-muted-foreground">
        <span>
          {SITE_NAME} · Site de fans non officiel, sans lien avec Konami.
        </span>
        <nav aria-label="Informations légales" className="flex flex-wrap gap-x-4 gap-y-1 sm:ml-auto">
          {LEGAL_LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="hover:text-foreground">
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
