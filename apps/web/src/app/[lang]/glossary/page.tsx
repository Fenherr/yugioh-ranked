import { BookOpen } from "lucide-react";
import type { Metadata } from "next";
import { getT } from "@/i18n/server";
import { GlossaryView } from "./glossary-view";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("glossary.title") };
}

/** Glossaire des mots-clés de Magic: The Gathering (définitions en français ou en anglais selon la langue). */
export default async function GlossaryPage() {
  const t = await getT();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <BookOpen className="size-6 text-primary" /> {t("glossary.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("glossary.intro")}</p>
      </div>
      <GlossaryView />
    </div>
  );
}
