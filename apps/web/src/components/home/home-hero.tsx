"use client";

import { Heart, Timer, Trophy, Users, Video } from "lucide-react";
import Link from "next/link";
import { RegisterButton } from "@/components/home/home-client";
import { buttonVariants } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { rich } from "@/i18n/rich";
import { useGame } from "@/lib/game";

const FEATURES = {
  YUGIOH: [
    { icon: Trophy, key: "ranked" },
    { icon: Video, key: "webcam" },
    { icon: Heart, key: "lp" },
    { icon: Timer, key: "bo3" },
  ],
  MTG_COMMANDER: [
    { icon: Users, key: "pods" },
    { icon: Video, key: "webcam" },
    { icon: Heart, key: "counters" },
    { icon: Timer, key: "noClock" },
  ],
} as const;

/** Titre, accroche et points forts de l'accueil, selon le jeu choisi dans l'en-tête. */
export function HomeHero() {
  const t = useT();
  const game = useGame();
  const mtg = game === "MTG_COMMANDER";
  return (
    <section className="flex flex-col items-center gap-6 text-center">
      <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
        {rich(mtg ? t("home.mtg.title") : t("home.title"), { accent: (c) => <span className="text-primary">{c}</span> })}
      </h1>
      <p className="max-w-2xl text-lg text-muted-foreground">{mtg ? t("home.mtg.subtitle") : t("home.subtitle")}</p>
      <div className="flex gap-3">
        <Link href="/play" className={buttonVariants({ size: "lg" })}>
          {t("home.play")}
        </Link>
        <RegisterButton />
      </div>
    </section>
  );
}

export function HomeFeatures() {
  const t = useT();
  const game = useGame();
  return (
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {game === "MTG_COMMANDER"
        ? FEATURES.MTG_COMMANDER.map(({ icon: Icon, key }) => (
            <div key={key} className="rounded-xl border bg-card p-5">
              <Icon className="mb-3 size-6 text-primary" />
              <h2 className="mb-1 font-semibold">{t(`home.mtg.features.${key}.title`)}</h2>
              <p className="text-sm text-muted-foreground">{t(`home.mtg.features.${key}.text`)}</p>
            </div>
          ))
        : FEATURES.YUGIOH.map(({ icon: Icon, key }) => (
            <div key={key} className="rounded-xl border bg-card p-5">
              <Icon className="mb-3 size-6 text-primary" />
              <h2 className="mb-1 font-semibold">{t(`home.features.${key}.title`)}</h2>
              <p className="text-sm text-muted-foreground">{t(`home.features.${key}.text`)}</p>
            </div>
          ))}
    </section>
  );
}
