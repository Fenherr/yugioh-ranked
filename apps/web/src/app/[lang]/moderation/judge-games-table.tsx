"use client";

import { GAMES, type GameKind } from "@ygo/shared";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useT } from "@/i18n/client";
import { setJudgeGamesAction } from "./actions";

type JudgeRow = { id: string; name: string; image: string | null; role: "judge" | "moderator" | "admin"; games: GameKind[] };

/** Une ligne par judge (modérateurs et admin compris) : cases à cocher des jeux arbitrés, enregistrées aussitôt. */
export function JudgeGamesTable({ judges }: { judges: JudgeRow[] }) {
  const t = useT();
  if (judges.length === 0) return <p className="rounded-xl border p-10 text-center text-sm text-muted-foreground">{t("moderation.none")}</p>;
  return (
    <section aria-label={t("moderation.judges")} className="rounded-xl border bg-card">
      <h2 className="border-b px-4 py-2 font-semibold">{t("moderation.judges")}</h2>
      <ul className="divide-y">
        {judges.map((judge) => (
          <JudgeLine key={judge.id} judge={judge} />
        ))}
      </ul>
    </section>
  );
}

function JudgeLine({ judge }: { judge: JudgeRow }) {
  const t = useT();
  const [games, setGames] = useState(judge.games);
  const [pending, startTransition] = useTransition();

  function toggle(game: GameKind, checked: boolean) {
    const next = checked ? [...games, game] : games.filter((g) => g !== game);
    if (next.length === 0) return void toast.error(t("judge.games.atLeastOne"));
    const previous = games;
    setGames(next);
    startTransition(async () => {
      const result = await setJudgeGamesAction(judge.id, next);
      if (!result.ok) {
        setGames(previous);
        return void toast.error(t("settings.notSaved"));
      }
      toast.success(t("moderation.saved", { name: judge.name }));
    });
  }

  return (
    <li data-judge={judge.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
      <span className="flex min-w-40 flex-1 items-center gap-2">
        <Avatar className="size-6">
          {judge.image && <AvatarImage src={judge.image} alt="" />}
          <AvatarFallback className="text-[10px]">{judge.name.slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <span className="font-medium">{judge.name}</span>
        <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{t(`moderation.roles.${judge.role}`)}</span>
      </span>
      <fieldset className="flex flex-wrap gap-4">
        <legend className="sr-only">{t("moderation.gamesOf", { name: judge.name })}</legend>
        {GAMES.map((game) => (
          <label key={game} className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={games.includes(game)}
              disabled={pending}
              onChange={(event) => toggle(game, event.target.checked)}
              aria-label={t("moderation.gameOf", { game: t(`games.${game}`), name: judge.name })}
            />
            {t(`games.${game}`)}
          </label>
        ))}
      </fieldset>
    </li>
  );
}
