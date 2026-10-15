import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getT } from "@/i18n/server";

export default async function PlayerNotFound() {
  const t = await getT();
  return (
    <div className="flex flex-col items-center gap-4 py-24 text-center">
      <h1 className="text-xl font-semibold">{t("profile.notFound.title")}</h1>
      <p className="text-sm text-muted-foreground">{t("profile.notFound.text")}</p>
      <Link href="/leaderboard" className={buttonVariants({ variant: "outline" })}>
        {t("profile.notFound.leaderboard")}
      </Link>
    </div>
  );
}
