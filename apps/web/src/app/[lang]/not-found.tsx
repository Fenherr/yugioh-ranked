import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getT } from "@/i18n/server";

export default async function NotFound() {
  const t = await getT();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center">
      <p className="font-mono text-5xl font-bold text-primary">404</p>
      <h1 className="text-xl font-semibold">{t("notFound.title")}</h1>
      <p className="text-sm text-muted-foreground">{t("notFound.text")}</p>
      <Link href="/" className={buttonVariants({ variant: "outline" })}>
        {t("notFound.home")}
      </Link>
    </div>
  );
}
