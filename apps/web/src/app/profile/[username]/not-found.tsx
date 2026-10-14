import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function PlayerNotFound() {
  return (
    <div className="flex flex-col items-center gap-4 py-24 text-center">
      <h1 className="text-xl font-semibold">Joueur introuvable</h1>
      <p className="text-sm text-muted-foreground">Aucun duelliste ne porte ce pseudo.</p>
      <Link href="/leaderboard" className={buttonVariants({ variant: "outline" })}>
        Voir le classement
      </Link>
    </div>
  );
}
