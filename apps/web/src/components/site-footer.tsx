import Link from "next/link";
import { getT } from "@/i18n/server";
import { LEGAL_LINKS } from "@/lib/legal";
import { SITE_NAME } from "@/lib/site";
import { LanguageSwitcher } from "./language-switcher";

export async function SiteFooter() {
  const t = await getT();
  return (
    <footer className="border-t">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 text-xs text-muted-foreground">
        <span>
          {SITE_NAME} · {t("footer.tagline")}
        </span>
        <nav aria-label={t("footer.legalNav")} className="flex flex-wrap gap-x-4 gap-y-1 sm:ml-auto">
          {LEGAL_LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="hover:text-foreground">
              {t(`footer.links.${link.key}`)}
            </Link>
          ))}
        </nav>
        <LanguageSwitcher />
      </div>
    </footer>
  );
}
