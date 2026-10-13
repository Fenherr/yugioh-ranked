import { Heart, Timer, Trophy, Video } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

const FEATURES = [
  {
    icon: Trophy,
    title: "Matchmaking classé",
    text: "Le système vous trouve un adversaire de votre niveau. Votre cote évolue après chaque duel (Glicko-2).",
  },
  {
    icon: Video,
    title: "Webcam & micro intégrés",
    text: "La caméra de votre adversaire s'affiche directement, terrain en vue. Rien à installer.",
  },
  {
    icon: Heart,
    title: "Points de vie en direct",
    text: "Chaque joueur gère ses PV, l'adversaire les voit en temps réel avec l'historique complet.",
  },
  {
    icon: Timer,
    title: "Bo3 en 50 minutes",
    text: "Le chrono démarre quand les deux joueurs sont prêts, comme en tournoi.",
  },
];

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-16 px-4 py-16">
      <section className="flex flex-col items-center gap-6 text-center">
        <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
          Vos duels Yu-Gi-Oh! en vrai, <span className="text-primary">à distance</span>.
        </h1>
        <p className="max-w-2xl text-lg text-muted-foreground">
          Jouez avec vos propres cartes face à un adversaire de votre niveau, par webcam. Grimpez dans le classement.
        </p>
        <div className="flex gap-3">
          <Link href="/play" className={buttonVariants({ size: "lg" })}>
            Jouer maintenant
          </Link>
          <Link href="/register" className={buttonVariants({ size: "lg", variant: "outline" })}>
            Créer un compte
          </Link>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <div key={title} className="rounded-xl border bg-card p-5">
            <Icon className="mb-3 size-6 text-primary" />
            <h2 className="mb-1 font-semibold">{title}</h2>
            <p className="text-sm text-muted-foreground">{text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
