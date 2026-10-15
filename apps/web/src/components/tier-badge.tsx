"use client";

import type { TierName } from "@ygo/shared";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils";

// La pastille porte la couleur du palier ; le texte reste neutre.
const TIER_DOT: Record<TierName, string> = {
  "Non classé": "bg-muted-foreground/50",
  Bronze: "bg-[#b4773f]",
  Argent: "bg-[#a8b0bd]",
  Or: "bg-[#e3b341]",
  Platine: "bg-[#3fb6a8]",
  Diamant: "bg-[#5b8def]",
  Maître: "bg-[#b06ce0]",
};

export function TierBadge({ tier, className }: { tier: TierName; className?: string }) {
  const t = useT();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        className,
      )}
    >
      <span aria-hidden className={cn("size-2 rounded-full", TIER_DOT[tier])} />
      {t(`tiers.${tier}`)}
    </span>
  );
}
