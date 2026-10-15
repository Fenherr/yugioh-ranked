import { Heart, Timer, Trophy, Video } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getT } from "@/i18n/server";
import { rich } from "@/i18n/rich";

const FEATURES = [
  { icon: Trophy, key: "ranked" },
  { icon: Video, key: "webcam" },
  { icon: Heart, key: "lp" },
  { icon: Timer, key: "bo3" },
] as const;

export default async function Home() {
  const t = await getT();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-16 px-4 py-16">
      <section className="flex flex-col items-center gap-6 text-center">
        <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
          {rich(t("home.title"), { accent: (c) => <span className="text-primary">{c}</span> })}
        </h1>
        <p className="max-w-2xl text-lg text-muted-foreground">{t("home.subtitle")}</p>
        <div className="flex gap-3">
          <Link href="/play" className={buttonVariants({ size: "lg" })}>
            {t("home.play")}
          </Link>
          <Link href="/register" className={buttonVariants({ size: "lg", variant: "outline" })}>
            {t("home.register")}
          </Link>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map(({ icon: Icon, key }) => (
          <div key={key} className="rounded-xl border bg-card p-5">
            <Icon className="mb-3 size-6 text-primary" />
            <h2 className="mb-1 font-semibold">{t(`home.features.${key}.title`)}</h2>
            <p className="text-sm text-muted-foreground">{t(`home.features.${key}.text`)}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
