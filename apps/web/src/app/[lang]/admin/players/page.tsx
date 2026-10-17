import type { Metadata } from "next";
import Link from "next/link";

/** Format abrégé dans la colonne des cotes (une cote par format joué). */
const FORMAT_SHORT: Record<string, string> = {
  YGO_STANDARD: "YGO",
  YGO_GENESYS: "Genesys",
  YGO_EDISON: "Edison",
  MTG_STANDARD: "MTG Std",
  MTG_PAUPER: "Pauper",
  MTG_COMMANDER: "Commander",
};
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { isSuspended, searchPlayers } from "@/lib/admin";
import { requireAdmin } from "@/lib/session";
import { ActionButton, BanForm } from "../action-button";
import { banPlayerAction, removePlayerAvatarAction, setJudgeRoleAction, setModeratorRoleAction, unbanPlayerAction } from "../actions";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export const metadata: Metadata = { title: "Joueurs" };

type Props = PageProps<"/[lang]/admin/players">;

export default function AdminPlayersPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
      <Players searchParams={searchParams} />
    </Suspense>
  );
}

async function Players({ searchParams }: { searchParams: Props["searchParams"] }) {
  const admin = await requireAdmin();
  const { q } = await searchParams;
  const query = typeof q === "string" ? q : "";
  const players = await searchPlayers(query);

  return (
    <>
      <form className="flex gap-2" role="search">
        <input
          name="q"
          defaultValue={query}
          placeholder="Pseudo ou email"
          aria-label="Rechercher un joueur"
          className="h-9 flex-1 rounded-md border bg-background px-3 text-sm"
        />
        <Button type="submit">Rechercher</Button>
      </form>

      <Card>
        <CardContent className="overflow-x-auto">
          {players.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Aucun joueur trouvé.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pr-3">
                    Joueur
                  </th>
                  <th scope="col" className="py-2 pr-3 max-md:hidden">
                    Email
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Cotes
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    Statut
                  </th>
                  <th scope="col" className="py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {players.map((player) => {
                  const suspended = isSuspended(player);
                  const name = player.displayUsername ?? player.username;
                  return (
                    <tr key={player.id} className="border-t align-middle">
                      <td className="py-2 pr-3">
                        <Avatar className="mr-2 inline-flex size-6 align-middle">
                          {player.image && <AvatarImage src={player.image} alt="" />}
                          <AvatarFallback className="text-[10px]">{(name ?? "?").slice(0, 2).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        {player.username ? (
                          <Link href={`/profile/${player.username}`} className="font-medium hover:underline">
                            {name}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">(sans pseudo)</span>
                        )}
                        {player.role === "admin" && <span className="ml-2 text-xs text-primary">admin</span>}
                        {player.role === "judge" && <span className="ml-2 text-xs text-primary">judge</span>}
                        {player.role === "moderator" && <span className="ml-2 text-xs text-primary">modérateur</span>}
                      </td>
                      <td className="py-2 pr-3 text-muted-foreground max-md:hidden">{player.email}</td>
                      <td className="py-2 pr-3 text-right font-mono text-xs tabular-nums">
                        {player.ratings.length === 0 && <span className="text-muted-foreground">—</span>}
                        {player.ratings.map((r) => (
                          <span key={r.format} className="block whitespace-nowrap" title={r.format}>
                            <span className="text-muted-foreground">{FORMAT_SHORT[r.format]}</span> {Math.round(r.rating)}
                            <span className="ml-1 text-muted-foreground">({r.matchesPlayed})</span>
                          </span>
                        ))}
                      </td>
                      <td className="py-2 pr-3 text-xs">
                        {suspended ? (
                          <span className="text-destructive">
                            Suspendu{" "}
                            {player.banExpires
                              ? `jusqu'au ${player.banExpires.toLocaleDateString("fr-FR")}`
                              : "définitivement"}
                            {player.banReason && <span className="block text-muted-foreground">« {player.banReason} »</span>}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Actif</span>
                        )}
                      </td>
                      <td className="flex flex-wrap justify-end gap-2 py-2">
                        {player.image && (
                          <ActionButton
                            action={removePlayerAvatarAction.bind(null, player.id)}
                            label="Retirer la photo"
                            variant="secondary"
                            confirm={`Retirer la photo de profil de ${name ?? "ce joueur"} ?`}
                          />
                        )}
                        {player.role !== "admin" && player.role !== "moderator" && player.username && (
                          <ActionButton
                            action={setJudgeRoleAction.bind(null, player.id, player.role !== "judge")}
                            label={player.role === "judge" ? "Retirer judge" : "Nommer judge"}
                            variant="secondary"
                          />
                        )}
                        {player.role !== "admin" && player.username && (
                          <ActionButton
                            action={setModeratorRoleAction.bind(null, player.id, player.role !== "moderator")}
                            label={player.role === "moderator" ? "Retirer modérateur" : "Nommer modérateur"}
                            variant="secondary"
                          />
                        )}
                        {player.id === admin.id || player.role === "admin" ? null : suspended ? (
                          <ActionButton
                            action={unbanPlayerAction.bind(null, player.id)}
                            label="Lever la suspension"
                            confirm={`Lever la suspension de ${name} ?`}
                          />
                        ) : (
                          <BanForm ban={banPlayerAction.bind(null, player.id)} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
