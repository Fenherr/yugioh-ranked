"use client";

import { ExternalLink, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useT } from "@/i18n/client";
import type { Banlist, BanlistCard, BanlistChanges, BanStatus } from "@/lib/banlist-parse";
import { cn } from "@/lib/utils";

/** Onglet affiché : derniers changements, ou une section (interdites, limitées…). */
type Tab = "CHANGES" | BanStatus;

/**
 * Banlist d'un format, en onglets comme la liste officielle de Konami : derniers changements, puis une section
 * par statut. Recherche par nom de carte ; pastille « New » sur les cartes changées à la dernière mise à jour.
 */
export function BanlistView({ list, changes, updated }: { list: Banlist; changes: BanlistChanges; updated: string }) {
  const t = useT();
  const isNew = useMemo(() => new Set(changes.fresh), [changes.fresh]);
  const [tab, setTab] = useState<Tab>(list.sections[0].status);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const match = (card: { name: string }) => !needle || card.name.toLowerCase().includes(needle);
  const changeCount = changes.fresh.length + changes.freed.length;

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "CHANGES", label: t("banlist.tabs.changes"), count: changeCount },
    ...list.sections.map((s) => ({ id: s.status, label: t(`banlist.tabs.${s.status}`), count: s.cards.length })),
  ];

  const sections =
    tab === "CHANGES"
      ? list.sections.map((s) => ({ status: s.status, cards: s.cards.filter((c) => isNew.has(c.name)) })).filter((s) => s.cards.length > 0)
      : list.sections.filter((s) => s.status === tab);
  const freed = tab === "CHANGES" ? changes.freed.filter(match) : [];

  const cardItem = (card: BanlistCard, extra?: string) => (
    <li key={card.name} className="flex items-baseline justify-between gap-2">
      <a href={card.url} target="_blank" rel="noreferrer" className="group flex min-w-0 items-baseline gap-1 hover:underline">
        <span className="truncate">{card.name}</span>
        {isNew.has(card.name) && (
          <span
            title={t("banlist.newHint")}
            className="shrink-0 self-center rounded border border-black bg-yellow-400 px-1 text-[10px] leading-4 font-bold text-black uppercase"
          >
            {t("banlist.new")}
          </span>
        )}
        <ExternalLink className="size-3 shrink-0 opacity-0 group-hover:opacity-60" aria-hidden />
      </a>
      {card.points !== undefined && (
        <span className="shrink-0 font-mono text-xs tabular-nums text-primary">{t("banlist.points", { points: card.points })}</span>
      )}
      {extra && <span className="shrink-0 text-xs text-muted-foreground">{extra}</span>}
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label={t("banlist.tabs.label")} className="flex flex-wrap gap-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={cn(
              "flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted",
              tab === item.id && "border-primary bg-primary text-primary-foreground hover:bg-primary/90",
            )}
          >
            {item.label}
            <span className={cn("rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground", tab === item.id && "bg-primary-foreground/20 text-primary-foreground")}>
              {item.count}
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-64 flex-1 items-center gap-2 rounded-md border bg-background px-2">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("banlist.search")}
            aria-label={t("banlist.search")}
            className="h-9 flex-1 bg-transparent text-sm outline-none"
          />
        </label>
        <p className="text-xs text-muted-foreground">
          {updated} ·{" "}
          <a href={list.source.url} target="_blank" rel="noreferrer" className="underline">
            {list.source.name}
          </a>
        </p>
      </div>

      {tab === "CHANGES" && changeCount === 0 && (
        <p className="rounded-xl border bg-card px-4 py-6 text-center text-sm text-muted-foreground">{t("banlist.noChanges")}</p>
      )}

      {sections.map((section) => {
        const cards = section.cards.filter(match);
        return (
          <section key={section.status} aria-label={t(`banlist.status.${section.status}`)} className="rounded-xl border bg-card">
            <header className="flex items-baseline justify-between border-b px-4 py-2">
              <h3 className="font-semibold">{t(`banlist.status.${section.status}`)}</h3>
              <span className="text-xs text-muted-foreground">{t("banlist.count", { count: cards.length })}</span>
            </header>
            {cards.length === 0 ? (
              <p className="px-4 py-3 text-sm text-muted-foreground">{t("banlist.none")}</p>
            ) : (
              <ul className="grid gap-x-6 gap-y-1 px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-3">{cards.map((card) => cardItem(card))}</ul>
            )}
          </section>
        );
      })}

      {tab === "CHANGES" && changes.freed.length > 0 && (
        <section aria-label={t("banlist.freed")} className="rounded-xl border bg-card">
          <header className="flex items-baseline justify-between border-b px-4 py-2">
            <h3 className="font-semibold">{t("banlist.freed")}</h3>
            <span className="text-xs text-muted-foreground">{t("banlist.count", { count: freed.length })}</span>
          </header>
          {freed.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">{t("banlist.none")}</p>
          ) : (
            <ul className="grid gap-x-6 gap-y-1 px-4 py-3 text-sm sm:grid-cols-2">
              {freed.map((card) => cardItem(card, t(`banlist.was.${card.was as "FORBIDDEN" | "LIMITED" | "SEMI_LIMITED"}`)))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
