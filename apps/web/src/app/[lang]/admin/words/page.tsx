import { prisma } from "@ygo/db";
import { BUILTIN_FORBIDDEN_WORDS } from "@ygo/shared";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/session";
import { ActionButton } from "../action-button";
import { removeForbiddenWordAction } from "../actions";
import { AddWordForm, TestUsernameForm } from "./word-forms";

export const metadata: Metadata = { title: "Mots interdits" };

export default function ForbiddenWordsPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
      <Words />
    </Suspense>
  );
}

async function Words() {
  await requireAdmin();
  const words = await prisma.forbiddenWord.findMany({ orderBy: { word: "asc" } });

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Mots interdits dans les pseudos</CardTitle>
          <CardDescription>
            Vérifiés à l&apos;inscription, au choix du pseudo et à chaque changement (les pseudos existants ne sont pas
            modifiés). La détection ignore majuscules, accents, chiffres ou symboles à la place des lettres et lettres
            répétées. Un mot de 5 lettres ou plus est refusé n&apos;importe où dans le pseudo ; un mot plus court seulement
            s&apos;il forme le pseudo entier ou un segment séparé par « _ », « . » ou « - ». La liste intégrée compte{" "}
            {BUILTIN_FORBIDDEN_WORDS.length} mots (insultes et propos haineux en 8 langues, usurpation de rôle, Konami).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <AddWordForm />
          <section aria-label="Mots ajoutés" className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">Mots ajoutés ({words.length})</h2>
            {words.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucun mot ajouté pour l&apos;instant.</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {words.map((w) => (
                  <li key={w.id} className="flex items-center gap-1 rounded-full border py-0.5 pr-0.5 pl-3 text-sm">
                    {w.word}
                    <ActionButton action={removeForbiddenWordAction.bind(null, w.id)} label="Retirer" variant="secondary" />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tester un pseudo</CardTitle>
          <CardDescription>Vérifie un pseudo avec la liste intégrée et les mots ajoutés.</CardDescription>
        </CardHeader>
        <CardContent>
          <TestUsernameForm />
        </CardContent>
      </Card>
    </>
  );
}
