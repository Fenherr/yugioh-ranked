import type { ReactNode } from "react";
import { LEGAL_UPDATED } from "@/lib/legal";

/** Mise en forme commune des pages légales (titres, paragraphes, listes, liens). */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article
      className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-10 text-sm leading-relaxed text-muted-foreground [&_a]:text-primary [&_a]:underline-offset-2 [&_a:hover]:underline [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground [&_h3]:mt-2 [&_h3]:font-medium [&_h3]:text-foreground [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-foreground [&_table]:w-full [&_td]:border-t [&_td]:py-2 [&_td]:pr-3 [&_td]:align-top [&_th]:pb-2 [&_th]:pr-3 [&_th]:text-left [&_th]:text-foreground [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1"
    >
      <header>
        <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
        <p className="text-xs">Dernière mise à jour : {LEGAL_UPDATED}</p>
      </header>
      {children}
    </article>
  );
}
